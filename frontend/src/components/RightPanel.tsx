import {
  AlertTriangle,
  Clock,
  Minus,
  PackageCheck,
  Plus,
  ShoppingBag,
  Trash2,
  XCircle,
} from "lucide-react";
import type { Cart, OrderStatus, OrderSummary } from "../types";

const ORDER_STEPS: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

interface RightPanelProps {
  cart: Cart | null;
  orders: OrderSummary[];
  onUpdateQty: (dishId: string, nextQty: number) => void;
  onClearCart: () => void;
  onQuickPreview: () => void;
  onCancelOrder: (orderId: string) => void;
}

export function RightPanel({
  cart,
  orders,
  onUpdateQty,
  onClearCart,
  onQuickPreview,
  onCancelOrder,
}: RightPanelProps) {
  const activeOrders = orders.slice(0, 4);

  return (
    <aside className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-slate-800 bg-slate-900/60 flex flex-col overflow-y-auto">
      {/* Live Cart Section */}
      <div className="p-4 border-b border-slate-800">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="h-4 w-4 text-orange-400" />
            <h2 className="text-sm font-semibold text-white">Live Cart</h2>
            {cart && cart.itemCount > 0 && (
              <span className="rounded-full bg-orange-500/20 px-2 py-0.5 text-[11px] font-medium text-orange-300">
                {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
              </span>
            )}
          </div>
          {cart && cart.items.length > 0 && (
            <button
              type="button"
              onClick={onClearCart}
              className="text-xs text-slate-400 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </button>
          )}
        </div>

        {!cart || cart.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-5 text-center text-xs text-slate-500">
            Your cart is empty. Ask Genie to find dishes and add them safely.
          </div>
        ) : (
          <div className="space-y-3">
            {cart.restaurant && (
              <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2">
                <div className="text-xs font-semibold text-white">
                  {cart.restaurant.name}
                </div>
                <div className="text-[11px] text-slate-400 flex items-center justify-between mt-0.5">
                  <span>
                    {cart.restaurant.cuisine} · {cart.restaurant.city}
                  </span>
                  <span className="flex items-center gap-1 text-emerald-400">
                    <Clock className="h-3 w-3" /> {cart.etaMinutes} min
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {cart.items.map((item) => (
                <div
                  key={item.dishId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      ₹{item.price} · Spice {item.spiceLevel}/5 ·{" "}
                      {item.jainFriendly ? "Jain" : item.vegType}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateQty(item.dishId, item.quantity - 1)
                      }
                      className="h-6 w-6 rounded bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <span className="w-5 text-center text-xs font-semibold">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateQty(item.dishId, item.quantity + 1)
                      }
                      className="h-6 w-6 rounded bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {cart.requiresHighValueConfirm && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                Total exceeds ₹2,000. Genie requires a second explicit
                confirmation before ordering.
              </div>
            )}

            {cart.exceedsBudget && !cart.requiresHighValueConfirm && (
              <div className="flex items-start gap-2 rounded-lg border border-orange-500/30 bg-orange-500/10 p-2 text-[11px] text-orange-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-orange-400 mt-0.5" />
                Above your default budget of ₹{cart.userBudget}.
              </div>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-slate-800">
              <div>
                <div className="text-[11px] text-slate-400">Cart Total</div>
                <div className="text-lg font-bold text-white">
                  ₹{cart.totalAmount}
                </div>
              </div>
              <button
                type="button"
                onClick={onQuickPreview}
                className="rounded-lg bg-orange-500 hover:bg-orange-400 px-3.5 py-2 text-xs font-semibold text-white transition cursor-pointer"
              >
                Preview Order with Genie
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Live Order Tracker (SSE-driven) */}
      <div className="p-4 flex-1">
        <div className="flex items-center gap-2 mb-3">
          <PackageCheck className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            Live Orders (SSE)
          </h2>
        </div>

        {activeOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            Placed orders stream real-time status updates here.
          </div>
        ) : (
          <div className="space-y-3">
            {activeOrders.map((order) => {
              const stepIdx = ORDER_STEPS.indexOf(order.status);
              const cancellable = ["PLACED", "ACCEPTED", "PREPARING"].includes(
                order.status,
              );

              return (
                <div
                  key={order.orderId}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-white truncate">
                      {order.restaurantName}
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        order.status === "CANCELLED"
                          ? "bg-rose-500/20 text-rose-300"
                          : order.status === "DELIVERED"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-sky-500/20 text-sky-300"
                      }`}
                    >
                      {order.status.replace(/_/g, " ")}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-400">
                    {order.items
                      .map((i) => `${i.name} ×${i.quantity}`)
                      .join(", ")}
                  </div>

                  {order.status !== "CANCELLED" && (
                    <div className="grid grid-cols-5 gap-1 pt-1">
                      {ORDER_STEPS.map((st, i) => (
                        <div
                          key={st}
                          title={st}
                          className={`h-1.5 rounded-full transition-colors ${
                            i <= stepIdx ? "bg-emerald-400" : "bg-slate-800"
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                    <span>
                      ₹{order.totalAmount} ·{" "}
                      {order.status === "DELIVERED"
                        ? "Delivered"
                        : order.status === "CANCELLED"
                          ? "Cancelled"
                          : `ETA ${order.etaMinutes}m`}
                    </span>
                    {cancellable && (
                      <button
                        type="button"
                        onClick={() => onCancelOrder(order.orderId)}
                        className="flex items-center gap-1 text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
