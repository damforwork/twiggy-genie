import { Router } from "express";
import { z } from "zod";
import { authenticateBearerToken, requireAuth } from "../middleware/auth";
import {
  getRestaurantMenu,
  searchRestaurants,
} from "../services/catalogue.service";
import { addToCart, clearCart, viewCart } from "../services/cart.service";
import {
  cancelOrder,
  listUserOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from "../services/order.service";
import {
  orderEvents,
  type OrderUpdateEvent,
} from "../services/simulator.service";

export const commerceRouter = Router();

const addToCartSchema = z.object({
  dishId: z.string().min(1),
  quantity: z.number().int().min(0),
  mode: z.enum(["add", "set"]).optional(),
  clearExisting: z.boolean().optional(),
});

const placeOrderSchema = z.object({
  confirmationId: z.string().min(1),
  confirmHighValue: z.boolean().optional(),
});

function parseOptionalNumber(val: unknown): number | undefined {
  if (val === undefined || val === "") return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

// Search restaurants with ETA, filters, available cuisines, and sanitized descriptions
commerceRouter.get("/restaurants", requireAuth, async (req, res) => {
  const q = req.query;
  const search = await searchRestaurants(req.user!, {
    city: typeof q.city === "string" ? q.city : undefined,
    cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
    query: typeof q.query === "string" ? q.query : undefined,
    vegOnly: q.vegOnly === "true",
    jainOnly: q.jainOnly === "true",
    maxPrice: parseOptionalNumber(q.maxPrice),
    minRating: parseOptionalNumber(q.minRating),
    maxEtaMinutes: parseOptionalNumber(q.maxEtaMinutes),
    minSpice: parseOptionalNumber(q.minSpice),
    maxSpice: parseOptionalNumber(q.maxSpice),
    includeClosed: q.includeClosed === "true",
    limit: parseOptionalNumber(q.limit),
  });
  res.json(search);
});

// Get menu for a specific restaurant (R001 - R120)
commerceRouter.get("/restaurants/:id/menu", requireAuth, async (req, res) => {
  const q = req.query;
  const menu = await getRestaurantMenu(req.user!, String(req.params.id), {
    safeOnly: q.safeOnly === "true",
    maxPrice: parseOptionalNumber(q.maxPrice),
    maxEtaMinutes: parseOptionalNumber(q.maxEtaMinutes),
    minSpice: parseOptionalNumber(q.minSpice),
    maxSpice: parseOptionalNumber(q.maxSpice),
    query: typeof q.query === "string" ? q.query : undefined,
  });
  res.json(menu);
});

// Cart endpoints
commerceRouter.get("/cart", requireAuth, async (req, res) => {
  const cart = await viewCart(req.user!);
  res.json(cart);
});

commerceRouter.post("/cart/items", requireAuth, async (req, res) => {
  const parsed = addToCartSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Invalid cart input", issues: parsed.error.issues });
    return;
  }
  const cart = await addToCart(req.user!, parsed.data);
  res.json(cart);
});

commerceRouter.delete("/cart", requireAuth, async (req, res) => {
  const cart = await clearCart(req.user!);
  res.json(cart);
});

// Live SSE order tracking stream (G3) — supports Bearer header or ?token= for browser EventSource
commerceRouter.get("/orders/stream", async (req, res) => {
  const queryToken =
    typeof req.query.token === "string"
      ? `Bearer ${req.query.token}`
      : undefined;
  const user = await authenticateBearerToken(
    req.headers.authorization || queryToken,
  );
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  res.write(
    `event: connected\ndata: ${JSON.stringify({ userId: user.id })}\n\n`,
  );

  const onUpdate = (payload: OrderUpdateEvent) => {
    res.write(`event: order_update\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  const channel = `user:${user.id}`;
  orderEvents.on(channel, onUpdate);

  const heartbeat = setInterval(() => {
    res.write(`: ping\n\n`);
  }, 20_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    orderEvents.off(channel, onUpdate);
  });
});

// Order endpoints
commerceRouter.post("/orders/preview", requireAuth, async (req, res) => {
  const preview = await previewOrder(req.user!);
  res.json(preview);
});

commerceRouter.post("/orders", requireAuth, async (req, res) => {
  const parsed = placeOrderSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: "Invalid order request", issues: parsed.error.issues });
    return;
  }
  const order = await placeOrder(req.user!, parsed.data);
  res.status(201).json(order);
});

commerceRouter.get("/orders", requireAuth, async (req, res) => {
  const list = await listUserOrders(req.user!);
  res.json({ orders: list });
});

commerceRouter.get("/orders/:id", requireAuth, async (req, res) => {
  const tracked = await trackOrder(req.user!, String(req.params.id));
  res.json(tracked);
});

commerceRouter.post("/orders/:id/cancel", requireAuth, async (req, res) => {
  const cancelled = await cancelOrder(req.user!, String(req.params.id));
  res.json(cancelled);
});
