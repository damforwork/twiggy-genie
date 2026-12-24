import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db/index";
import { cartItems, dishes, restaurants } from "../db/schema";
import { computeDeliveryEta } from "../config/cities";
import {
  HIGH_VALUE_THRESHOLD,
  sanitizeUntrustedText,
  validateDishForCart,
} from "../guardrails/index";
import type { SafeUser } from "./auth.service";

export class DomainError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    status = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function viewCart(user: SafeUser) {
  const rows = await db
    .select({
      cartItemId: cartItems.id,
      quantity: cartItems.quantity,
      dish: dishes,
      restaurant: restaurants,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id));

  if (rows.length === 0) {
    return {
      restaurant: null,
      items: [],
      itemCount: 0,
      totalAmount: 0,
      etaMinutes: 0,
      userBudget: user.defaultBudget,
      exceedsBudget: false,
      requiresHighValueConfirm: false,
      cartHash: "EMPTY",
    };
  }

  const restaurant = rows[0].restaurant;
  const maxPrep = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const etaMinutes = computeDeliveryEta(
    maxPrep,
    user.lat,
    user.lng,
    restaurant.lat,
    restaurant.lng
  );

  const items = rows
    .map((r) => ({
      dishId: r.dish.id,
      name: r.dish.name,
      price: r.dish.price,
      quantity: r.quantity,
      lineTotal: r.dish.price * r.quantity,
      vegType: r.dish.vegType,
      jainFriendly: r.dish.jainFriendly,
      spiceLevel: r.dish.spiceLevel,
      allergens: r.dish.allergens,
      prepMinutes: r.dish.prepMinutes,
    }))
    .sort((a, b) => a.dishId.localeCompare(b.dishId));

  const totalAmount = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

  const hashPayload = JSON.stringify({
    restaurantId: restaurant.id,
    items: items.map((i) => ({ id: i.dishId, qty: i.quantity, price: i.price })),
  });
  const cartHash = crypto.createHash("sha256").update(hashPayload).digest("hex");

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitizeUntrustedText(restaurant.description),
      isOpen: restaurant.isOpen,
    },
    items,
    itemCount,
    totalAmount,
    etaMinutes,
    userBudget: user.defaultBudget,
    exceedsBudget: totalAmount > user.defaultBudget,
    requiresHighValueConfirm: totalAmount > HIGH_VALUE_THRESHOLD,
    cartHash,
  };
}

export async function addToCart(
  user: SafeUser,
  input: {
    dishId: string;
    quantity: number;
    mode?: "add" | "set";
    clearExisting?: boolean;
  }
) {
  const dishId = input.dishId.trim().toUpperCase();
  const mode = input.mode ?? "add";

  // Allow quantity: 0 to remove an item cleanly during multi-turn swaps
  if (input.quantity === 0) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)));
    return await viewCart(user);
  }

  if (input.quantity < 0 || !Number.isInteger(input.quantity)) {
    throw new DomainError("Quantity must be a non-negative integer", "INVALID_QUANTITY", 400);
  }

  const [found] = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId))
    .limit(1);

  if (!found) {
    throw new DomainError(`Dish '${dishId}' not found`, "DISH_NOT_FOUND", 404);
  }

  // HARD CODE-LEVEL GUARDRAIL (M5): closed restaurant, diet, allergens
  const safety = validateDishForCart(user, found.dish, found.restaurant);
  if (!safety.ok) {
    throw new DomainError(safety.reason, safety.code, 400, {
      dishId: found.dish.id,
      dishName: found.dish.name,
      restaurantId: found.restaurant.id,
    });
  }

  // Enforce single restaurant per cart
  const existingRows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.userId, user.id));

  if (
    existingRows.length > 0 &&
    existingRows[0].restaurantId !== found.restaurant.id
  ) {
    if (!input.clearExisting) {
      throw new DomainError(
        `Your cart currently has items from restaurant ${existingRows[0].restaurantId}. Pass clearExisting=true to replace the cart with ${found.restaurant.name}.`,
        "CART_RESTAURANT_CONFLICT",
        409,
        {
          currentRestaurantId: existingRows[0].restaurantId,
          requestedRestaurantId: found.restaurant.id,
        }
      );
    }
    await db.delete(cartItems).where(eq(cartItems.userId, user.id));
  }

  const existingDish = existingRows.find(
    (r) => r.dishId === found.dish.id && r.restaurantId === found.restaurant.id
  );

  if (existingDish) {
    const nextQty =
      mode === "set" ? input.quantity : existingDish.quantity + input.quantity;
    await db
      .update(cartItems)
      .set({ quantity: nextQty, updatedAt: new Date() })
      .where(eq(cartItems.id, existingDish.id));
  } else {
    await db.insert(cartItems).values({
      userId: user.id,
      restaurantId: found.restaurant.id,
      dishId: found.dish.id,
      quantity: input.quantity,
    });
  }

  return await viewCart(user);
}

export async function clearCart(user: SafeUser) {
  await db.delete(cartItems).where(eq(cartItems.userId, user.id));
  return await viewCart(user);
}