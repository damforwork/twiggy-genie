import { EventEmitter } from "node:events";
import { eq } from "drizzle-orm";
import { db } from "../db/index";
import { orders } from "../db/schema";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderUpdateEvent {
  orderId: string;
  userId: string;
  restaurantId: string;
  status: OrderStatus;
  etaMinutes: number;
  updatedAt: string;
}

const TRANSITION_STEPS: Array<{ status: OrderStatus; delayMs: number }> = [
  { status: "ACCEPTED", delayMs: 8_000 },
  { status: "PREPARING", delayMs: 16_000 },
  { status: "OUT_FOR_DELIVERY", delayMs: 24_000 },
  { status: "DELIVERED", delayMs: 32_000 },
];

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

const activeTimers = new Map<string, NodeJS.Timeout[]>();

export function emitOrderUpdate(event: OrderUpdateEvent) {
  orderEvents.emit(`user:${event.userId}`, event);
}

export function stopOrderSimulation(orderId: string) {
  const timers = activeTimers.get(orderId);
  if (timers) {
    for (const timer of timers) clearTimeout(timer);
    activeTimers.delete(orderId);
  }
}

export function startOrderSimulation(order: {
  id: string;
  userId: string;
  restaurantId: string;
  etaMinutes: number;
}) {
  stopOrderSimulation(order.id);
  const timers: NodeJS.Timeout[] = [];

  for (const step of TRANSITION_STEPS) {
    const timer = setTimeout(async () => {
      try {
        const [current] = await db
          .select()
          .from(orders)
          .where(eq(orders.id, order.id))
          .limit(1);

        if (!current || current.status === "CANCELLED" || current.status === "DELIVERED") {
          stopOrderSimulation(order.id);
          return;
        }

        const now = new Date();
        await db
          .update(orders)
          .set({ status: step.status, updatedAt: now })
          .where(eq(orders.id, order.id));

        emitOrderUpdate({
          orderId: order.id,
          userId: order.userId,
          restaurantId: order.restaurantId,
          status: step.status,
          etaMinutes: step.status === "DELIVERED" ? 0 : order.etaMinutes,
          updatedAt: now.toISOString(),
        });

        if (step.status === "DELIVERED") {
          stopOrderSimulation(order.id);
        }
      } catch (err) {
        console.error(`[Simulator] Failed transitioning order ${order.id}:`, err);
      }
    }, step.delayMs);

    timers.push(timer);
  }

  activeTimers.set(order.id, timers);
}