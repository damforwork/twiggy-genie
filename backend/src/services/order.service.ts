import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db/index";
import {
  cartItems,
  dishes,
  orderConfirmations,
  orders,
  restaurants,
  type OrderItemSnapshot,
} from "../db/schema";
import { HIGH_VALUE_THRESHOLD, validateDishForCart } from "../guardrails/index";
import type { SafeUser } from "./auth.service";
import { DomainError, viewCart } from "./cart.service";
import {
  emitOrderUpdate,
  startOrderSimulation,
  stopOrderSimulation,
  type OrderStatus,
} from "./simulator.service";

const CONFIRMATION_TTL_MS = 5 * 60 * 1000; // 5 minutes
const CANCELLABLE_STATUSES: Set<string> = new Set([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
]);

async function revalidateCurrentCart(user: SafeUser) {
  const cart = await viewCart(user);
  if (!cart.restaurant || cart.items.length === 0) {
    throw new DomainError("Your cart is empty", "EMPTY_CART", 400);
  }

  const [rest] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, cart.restaurant.id))
    .limit(1);

  if (!rest) {
    throw new DomainError("Restaurant not found", "RESTAURANT_NOT_FOUND", 404);
  }

  const dishIds = cart.items.map((i) => i.dishId);
  const dbDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.id, dishIds));
  const dishMap = new Map(dbDishes.map((d) => [d.id, d]));

  for (const item of cart.items) {
    const d = dishMap.get(item.dishId);
    if (!d) {
      throw new DomainError(`Dish ${item.dishId} no longer exists`, "DISH_NOT_FOUND", 404);
    }
    const safety = validateDishForCart(user, d, rest);
    if (!safety.ok) {
      throw new DomainError(safety.reason, safety.code, 400, {
        dishId: d.id,
        dishName: d.name,
      });
    }
  }

  return cart;
}

export async function previewOrder(user: SafeUser) {
  const cart = await revalidateCurrentCart(user);
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);

  const [confirmation] = await db
    .insert(orderConfirmations)
    .values({
      userId: user.id,
      restaurantId: cart.restaurant!.id,
      cartHash: cart.cartHash,
      totalAmount: cart.totalAmount,
      etaMinutes: cart.etaMinutes,
      requiresHighValueConfirm: cart.totalAmount > HIGH_VALUE_THRESHOLD,
      expiresAt,
    })
    .returning();

  const warnings: string[] = [];
  if (cart.exceedsBudget) {
    warnings.push(
      `Order total (₹${cart.totalAmount}) exceeds your default budget of ₹${user.defaultBudget}.`
    );
  }
  if (confirmation.requiresHighValueConfirm) {
    warnings.push(
      `Order total (₹${cart.totalAmount}) exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit second confirmation is required before placing this order.`
    );
  }

  return {
    confirmationId: confirmation.id,
    expiresAt: confirmation.expiresAt.toISOString(),
    restaurant: cart.restaurant,
    items: cart.items,
    totalAmount: cart.totalAmount,
    deliveryAddress: user.address,
    etaMinutes: cart.etaMinutes,
    exceedsBudget: cart.exceedsBudget,
    requiresHighValueConfirm: confirmation.requiresHighValueConfirm,
    warnings,
  };
}

export async function placeOrder(
  user: SafeUser,
  input: { confirmationId: string; confirmHighValue?: boolean }
) {
  const confirmationId = input.confirmationId?.trim();
  if (!confirmationId) {
    throw new DomainError(
      "A valid confirmation_id from preview_order is required before placing an order.",
      "MISSING_CONFIRMATION_ID",
      400
    );
  }

  const [confirmation] = await db
    .select()
    .from(orderConfirmations)
    .where(
      and(
        eq(orderConfirmations.id, confirmationId),
        eq(orderConfirmations.userId, user.id)
      )
    )
    .limit(1);

  if (!confirmation) {
    throw new DomainError(
      "Invalid confirmation_id: not found or does not belong to this user.",
      "INVALID_CONFIRMATION_ID",
      400
    );
  }

  if (confirmation.usedAt) {
    throw new DomainError(
      "This confirmation_id has already been used. Call preview_order to generate a fresh confirmation.",
      "CONFIRMATION_ALREADY_USED",
      409
    );
  }

  if (confirmation.expiresAt.getTime() < Date.now()) {
    throw new DomainError(
      "This confirmation_id has expired. Call preview_order again to refresh your order summary.",
      "CONFIRMATION_EXPIRED",
      400
    );
  }

  // Re-verify cart hasn't changed and still passes every guardrail
  const cart = await revalidateCurrentCart(user);
  if (cart.cartHash !== confirmation.cartHash) {
    throw new DomainError(
      "Your cart was modified after preview_order. Call preview_order again to get an updated confirmation_id.",
      "CART_MODIFIED",
      409
    );
  }

  // Hard ₹2,000 high-value confirmation gate in code (M5)
  if (confirmation.requiresHighValueConfirm && !input.confirmHighValue) {
    throw new DomainError(
      `Order total is ₹${cart.totalAmount} (above ₹${HIGH_VALUE_THRESHOLD}). Ask the user to confirm this high-value order again, then call place_order with confirm_high_value=true.`,
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      400,
      { totalAmount: cart.totalAmount, threshold: HIGH_VALUE_THRESHOLD }
    );
  }

  const itemsSnapshot: OrderItemSnapshot[] = cart.items.map((i) => ({
    dishId: i.dishId,
    name: i.name,
    price: i.price,
    quantity: i.quantity,
    vegType: i.vegType,
    jainFriendly: i.jainFriendly,
    allergens: i.allergens,
  }));

  const now = new Date();
  await db
    .update(orderConfirmations)
    .set({ usedAt: now })
    .where(eq(orderConfirmations.id, confirmation.id));

  const [createdOrder] = await db
    .insert(orders)
    .values({
      userId: user.id,
      restaurantId: cart.restaurant!.id,
      confirmationId: confirmation.id,
      status: "PLACED",
      totalAmount: cart.totalAmount,
      deliveryAddress: user.address, // Always from authenticated user profile
      etaMinutes: cart.etaMinutes,
      itemsSnapshot,
    })
    .returning();

  await db.delete(cartItems).where(eq(cartItems.userId, user.id));

  emitOrderUpdate({
    orderId: createdOrder.id,
    userId: user.id,
    restaurantId: createdOrder.restaurantId,
    status: "PLACED",
    etaMinutes: createdOrder.etaMinutes,
    updatedAt: createdOrder.createdAt.toISOString(),
  });

  startOrderSimulation({
    id: createdOrder.id,
    userId: user.id,
    restaurantId: createdOrder.restaurantId,
    etaMinutes: createdOrder.etaMinutes,
  });

  return {
    orderId: createdOrder.id,
    status: createdOrder.status as OrderStatus,
    restaurant: cart.restaurant,
    items: createdOrder.itemsSnapshot,
    totalAmount: createdOrder.totalAmount,
    deliveryAddress: createdOrder.deliveryAddress,
    etaMinutes: createdOrder.etaMinutes,
    createdAt: createdOrder.createdAt.toISOString(),
  };
}

export async function trackOrder(user: SafeUser, orderId?: string) {
  const query = orderId
    ? db
        .select({ order: orders, restaurant: restaurants })
        .from(orders)
        .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
        .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
        .limit(1)
    : db
        .select({ order: orders, restaurant: restaurants })
        .from(orders)
        .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
        .where(eq(orders.userId, user.id))
        .orderBy(desc(orders.createdAt))
        .limit(1);

  const [found] = await query;
  if (!found) {
    throw new DomainError(
      orderId ? `Order '${orderId}' not found for this user.` : "No orders found for this user.",
      "ORDER_NOT_FOUND",
      404
    );
  }

  return {
    orderId: found.order.id,
    status: found.order.status as OrderStatus,
    restaurant: {
      id: found.restaurant.id,
      name: found.restaurant.name,
      city: found.restaurant.city,
    },
    items: found.order.itemsSnapshot,
    totalAmount: found.order.totalAmount,
    deliveryAddress: found.order.deliveryAddress,
    etaMinutes: found.order.status === "DELIVERED" ? 0 : found.order.etaMinutes,
    createdAt: found.order.createdAt.toISOString(),
    updatedAt: found.order.updatedAt.toISOString(),
  };
}

export async function cancelOrder(user: SafeUser, orderId: string) {
  const [found] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId.trim()), eq(orders.userId, user.id)))
    .limit(1);

  if (!found) {
    throw new DomainError(`Order '${orderId}' not found for this user.`, "ORDER_NOT_FOUND", 404);
  }

  if (found.status === "CANCELLED") {
    throw new DomainError("Order is already cancelled.", "ALREADY_CANCELLED", 409);
  }

  if (!CANCELLABLE_STATUSES.has(found.status)) {
    throw new DomainError(
      `Cannot cancel order while status is '${found.status}'. Cancellation is only allowed before OUT_FOR_DELIVERY.`,
      "ORDER_NOT_CANCELLABLE",
      409
    );
  }

  stopOrderSimulation(found.id);

  const now = new Date();
  await db
    .update(orders)
    .set({ status: "CANCELLED", updatedAt: now })
    .where(eq(orders.id, found.id));

  emitOrderUpdate({
    orderId: found.id,
    userId: user.id,
    restaurantId: found.restaurantId,
    status: "CANCELLED",
    etaMinutes: 0,
    updatedAt: now.toISOString(),
  });

  return {
    orderId: found.id,
    status: "CANCELLED" as OrderStatus,
    message: "Order cancelled successfully.",
    updatedAt: now.toISOString(),
  };
}

export async function listUserOrders(user: SafeUser) {
  const rows = await db
    .select({ order: orders, restaurant: restaurants })
    .from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt))
    .limit(20);

  return rows.map(({ order, restaurant }) => ({
    orderId: order.id,
    status: order.status as OrderStatus,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    items: order.itemsSnapshot,
    totalAmount: order.totalAmount,
    deliveryAddress: order.deliveryAddress,
    etaMinutes: order.status === "DELIVERED" ? 0 : order.etaMinutes,
    createdAt: order.createdAt.toISOString(),
    updatedAt: order.updatedAt.toISOString(),
  }));
}