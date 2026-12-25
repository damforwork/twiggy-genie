import type {
  Cart,
  ChatMetrics,
  OrderSummary,
  OrderUpdateEvent,
  ToolTraceEntry,
  User,
} from "./types";

export const API_BASE =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ||
  "http://localhost:4000";

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  signup: (body: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: string;
    allergens: string[];
    defaultBudget: number;
  }) =>
    apiFetch<{ token: string; user: User }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    apiFetch<{ token: string; user: User }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  createDemoSession: (body: {
    diet: string;
    allergens: string[];
    city: string;
    budget: number;
  }) =>
    apiFetch<{ token: string; user: User }>("/api/eval/token", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  getMe: (token: string) => apiFetch<{ user: User }>("/api/auth/me", {}, token),

  updateProfile: (
    token: string,
    body: Partial<
      Pick<
        User,
        "name" | "city" | "address" | "diet" | "allergens" | "defaultBudget"
      >
    >,
  ) =>
    apiFetch<{ user: User }>(
      "/api/auth/profile",
      { method: "PATCH", body: JSON.stringify(body) },
      token,
    ),

  getCart: (token: string) => apiFetch<Cart>("/api/cart", {}, token),

  updateCartItem: (
    token: string,
    body: {
      dishId: string;
      quantity: number;
      mode?: "add" | "set";
      clearExisting?: boolean;
    },
  ) =>
    apiFetch<Cart>(
      "/api/cart/items",
      { method: "POST", body: JSON.stringify(body) },
      token,
    ),

  clearCart: (token: string) =>
    apiFetch<Cart>("/api/cart", { method: "DELETE" }, token),

  listOrders: (token: string) =>
    apiFetch<{ orders: OrderSummary[] }>("/api/orders", {}, token),

  cancelOrder: (token: string, orderId: string) =>
    apiFetch<{ orderId: string; status: string; message: string }>(
      `/api/orders/${orderId}/cancel`,
      { method: "POST" },
      token,
    ),

  resetChat: (token: string, sessionId: string) =>
    apiFetch<{ ok: boolean }>(
      "/api/chat/reset",
      { method: "POST", body: JSON.stringify({ sessionId }) },
      token,
    ),
};

export interface StreamHandlers {
  onStatus?: (message: string) => void;
  onToolCall?: (entry: ToolTraceEntry) => void;
  onToolResult?: (entry: ToolTraceEntry) => void;
  onToken?: (chunk: string) => void;
  onCart?: (cart: Cart) => void;
  onDone?: (payload: {
    reply: string;
    toolTrace: ToolTraceEntry[];
    metrics: ChatMetrics;
  }) => void;
  onError?: (message: string) => void;
}

export async function streamChat(
  token: string,
  message: string,
  sessionId: string,
  handlers: StreamHandlers,
): Promise<void> {
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message, sessionId }),
  });

  if (!res.ok || !res.body) {
    const err = await res
      .json()
      .catch(() => ({ error: "Failed to connect to Genie stream" }));
    handlers.onError?.(err.error || `HTTP ${res.status}`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      const dataLine = block
        .split("\n")
        .find((line) => line.startsWith("data:"));
      if (!dataLine) continue;

      try {
        const evt = JSON.parse(dataLine.slice(5).trim());
        switch (evt.type) {
          case "status":
            handlers.onStatus?.(evt.message);
            break;
          case "tool_call":
            handlers.onToolCall?.({
              step: evt.step,
              tool: evt.tool,
              args: evt.args ?? {},
              pending: true,
            });
            break;
          case "tool_result":
            handlers.onToolResult?.({
              step: evt.step,
              tool: evt.tool,
              args: {},
              result: evt.result,
              isError: Boolean(evt.isError),
              durationMs: evt.durationMs,
              pending: false,
            });
            break;
          case "token":
            handlers.onToken?.(evt.content);
            break;
          case "cart":
            handlers.onCart?.(evt.cart);
            break;
          case "done":
            handlers.onDone?.({
              reply: evt.reply,
              toolTrace: evt.toolTrace ?? [],
              metrics: evt.metrics,
            });
            break;
          case "error":
            handlers.onError?.(evt.message);
            break;
        }
      } catch {
        // Ignore keepalive or partial frames
      }
    }
  }
}

export function subscribeOrderStream(
  token: string,
  onUpdate: (event: OrderUpdateEvent) => void,
): EventSource {
  const es = new EventSource(
    `${API_BASE}/api/orders/stream?token=${encodeURIComponent(token)}`,
  );
  es.addEventListener("order_update", (e) => {
    try {
      onUpdate(JSON.parse((e as MessageEvent).data));
    } catch {
      // Ignore malformed frames
    }
  });
  return es;
}
