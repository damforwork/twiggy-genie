import { sql } from "drizzle-orm";
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export interface OrderItemSnapshot {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  address: text("address").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  diet: text("diet").notNull().default("veg"), // veg | nonveg | jain | eggetarian
  allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
  defaultBudget: integer("default_budget").notNull().default(500),
  isEvalUser: boolean("is_eval_user").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(), // R001 - R120
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
  },
  (t) => [
    index("restaurants_city_idx").on(t.city),
    index("restaurants_cuisine_idx").on(t.cuisine),
    index("restaurants_is_open_idx").on(t.isOpen),
  ]
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(), // D0001 - D3000
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type").notNull(), // veg | egg | nonveg
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(), // 0 - 5
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (t) => [
    index("dishes_restaurant_idx").on(t.restaurantId),
    index("dishes_veg_type_idx").on(t.vegType),
    index("dishes_price_idx").on(t.price),
  ]
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("cart_items_user_dish_uidx").on(t.userId, t.dishId),
    index("cart_items_user_idx").on(t.userId),
  ]
);

export const orderConfirmations = pgTable(
  "order_confirmations",
  {
    id: uuid("id").defaultRandom().primaryKey(), // confirmation_id
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    cartHash: text("cart_hash").notNull(),
    totalAmount: integer("total_amount").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    requiresHighValueConfirm: boolean("requires_high_value_confirm")
      .notNull()
      .default(false),
    expiresAt: timestamp("expires_at").notNull(),
    usedAt: timestamp("used_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("order_confirmations_user_idx").on(t.userId)]
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    confirmationId: uuid("confirmation_id")
      .notNull()
      .unique()
      .references(() => orderConfirmations.id),
    status: text("status").notNull().default("PLACED"), // PLACED | ACCEPTED | PREPARING | OUT_FOR_DELIVERY | DELIVERED | CANCELLED
    totalAmount: integer("total_amount").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    itemsSnapshot: jsonb("items_snapshot").$type<OrderItemSnapshot[]>().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("orders_user_idx").on(t.userId)]
);