export type DietType = "veg" | "nonveg" | "jain" | "eggetarian";

export interface User {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  diet: DietType;
  allergens: string[];
  defaultBudget: number;
  isEvalUser?: boolean;
}

export interface CartItem {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  lineTotal: number;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  prepMinutes: number;
}

export interface Cart {
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  } | null;
  items: CartItem[];
  itemCount: number;
  totalAmount: number;
  etaMinutes: number;
  userBudget: number;
  exceedsBudget: boolean;
  requiresHighValueConfirm: boolean;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderSummary {
  orderId: string;
  status: OrderStatus;
  restaurantId: string;
  restaurantName: string;
  items: Array<{
    dishId: string;
    name: string;
    price: number;
    quantity: number;
  }>;
  totalAmount: number;
  deliveryAddress: string;
  etaMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderUpdateEvent {
  orderId: string;
  userId: string;
  restaurantId: string;
  status: OrderStatus;
  etaMinutes: number;
  updatedAt: string;
}

export interface ToolTraceEntry {
  step: number;
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
  pending?: boolean;
}

export interface ChatMetrics {
  latencyMs: number;
  toolCalls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  model: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  toolTrace?: ToolTraceEntry[];
  metrics?: ChatMetrics;
  streaming?: boolean;
  timestamp: string;
}
