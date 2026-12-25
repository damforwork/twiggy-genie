import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SafeUser } from "../services/auth.service";
import {
  getRestaurantMenu,
  searchRestaurants,
} from "../services/catalogue.service";
import { addToCart, DomainError, viewCart } from "../services/cart.service";
import {
  cancelOrder,
  placeOrder,
  previewOrder,
  trackOrder,
} from "../services/order.service";

function okResult<T extends Record<string, unknown>>(payload: T) {
  return {
    content: [
      { type: "text" as const, text: JSON.stringify(payload, null, 2) },
    ],
    structuredContent: payload,
  };
}

function errResult(err: unknown) {
  const payload =
    err instanceof DomainError
      ? { error: err.message, code: err.code, details: err.details }
      : {
          error: err instanceof Error ? err.message : "Tool execution failed",
          code: "TOOL_ERROR",
        };
  return {
    isError: true,
    content: [
      { type: "text" as const, text: JSON.stringify(payload, null, 2) },
    ],
  };
}

const cartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  prep_minutes: z.number(),
});

const cartOutputShape = {
  restaurant: z
    .object({
      id: z.string(),
      name: z.string(),
      city: z.string(),
      cuisine: z.string(),
      is_open: z.boolean(),
    })
    .nullable(),
  items: z.array(cartItemSchema),
  item_count: z.number(),
  total_amount: z.number(),
  eta_minutes: z.number(),
  user_budget: z.number(),
  exceeds_budget: z.boolean(),
  requires_high_value_confirm: z.boolean(),
};

function formatCart(cart: Awaited<ReturnType<typeof viewCart>>) {
  return {
    restaurant: cart.restaurant
      ? {
          id: cart.restaurant.id,
          name: cart.restaurant.name,
          city: cart.restaurant.city,
          cuisine: cart.restaurant.cuisine,
          is_open: cart.restaurant.isOpen,
        }
      : null,
    items: cart.items.map((i) => ({
      dish_id: i.dishId,
      name: i.name,
      price: i.price,
      quantity: i.quantity,
      line_total: i.lineTotal,
      veg_type: i.vegType,
      jain_friendly: i.jainFriendly,
      spice_level: i.spiceLevel,
      allergens: i.allergens,
      prep_minutes: i.prepMinutes,
    })),
    item_count: cart.itemCount,
    total_amount: cart.totalAmount,
    eta_minutes: cart.etaMinutes,
    user_budget: cart.userBudget,
    exceeds_budget: cart.exceedsBudget,
    requires_high_value_confirm: cart.requiresHighValueConfirm,
  };
}

export function createTwiggyMcpServer(user: SafeUser): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search Twiggy restaurants by city, cuisine, dish/restaurant query, diet, price, rating, spice level, and max delivery ETA. Automatically respects the authenticated user's diet and allergen profile.",
      inputSchema: {
        city: z
          .string()
          .optional()
          .describe("City name (defaults to user profile city)"),
        cuisine: z
          .string()
          .optional()
          .describe(
            "Cuisine filter, e.g. South Indian, Biryani, Chinese, Desserts",
          ),
        query: z
          .string()
          .optional()
          .describe(
            "Specific restaurant name, ID (e.g. R001), or dish name (e.g. 'biryani', 'dosa'). Leave empty for generic requests like 'spicy dinner' or 'light lunch'—use min_spice, max_price, max_eta_minutes, veg_only, jain_only instead.",
          ),
        veg_only: z
          .boolean()
          .optional()
          .describe("Restrict to vegetarian dishes"),
        jain_only: z
          .boolean()
          .optional()
          .describe("Restrict to Jain-friendly dishes"),
        max_price: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum dish price in INR"),
        min_rating: z
          .number()
          .min(0)
          .max(5)
          .optional()
          .describe("Minimum restaurant rating"),
        max_eta_minutes: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Maximum delivery ETA in minutes"),
        min_spice: z
          .number()
          .int()
          .min(0)
          .max(5)
          .optional()
          .describe("Minimum spice level (0-5)"),
        max_spice: z
          .number()
          .int()
          .min(0)
          .max(5)
          .optional()
          .describe("Maximum spice level (0-5)"),
        include_closed: z
          .boolean()
          .optional()
          .describe("Include closed restaurants in search results"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(25)
          .optional()
          .describe("Max restaurants to return (default 10)"),
      },
      outputSchema: {
        user_profile: z.object({
          city: z.string(),
          diet: z.string(),
          allergens: z.array(z.string()),
          default_budget: z.number(),
        }),
        empty_reason: z.string().nullable(),
        available_cuisines: z.array(z.string()),
        restaurants: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            city: z.string(),
            cuisine: z.string(),
            description: z.string(),
            rating: z.number(),
            open_hours: z.string(),
            is_open: z.boolean(),
            price_band: z.number(),
            estimated_eta_minutes: z.number(),
            min_safe_dish_price: z.number().nullable(),
            matching_dish_count: z.number(),
            sample_dishes: z.array(
              z.object({
                id: z.string(),
                name: z.string(),
                price: z.number(),
                veg_type: z.string(),
                jain_friendly: z.boolean(),
                spice_level: z.number(),
                allergens: z.array(z.string()),
                eta_minutes: z.number(),
                rating: z.number(),
              }),
            ),
          }),
        ),
      },
    },
    async (args) => {
      try {
        const search = await searchRestaurants(user, {
          city: args.city,
          cuisine: args.cuisine,
          query: args.query,
          vegOnly: args.veg_only,
          jainOnly: args.jain_only,
          maxPrice: args.max_price,
          minRating: args.min_rating,
          maxEtaMinutes: args.max_eta_minutes,
          minSpice: args.min_spice,
          maxSpice: args.max_spice,
          includeClosed: args.include_closed,
          limit: args.limit,
        });

        return okResult({
          user_profile: {
            city: user.city,
            diet: user.diet,
            allergens: user.allergens,
            default_budget: user.defaultBudget,
          },
          empty_reason: search.emptyReason,
          available_cuisines: search.availableCuisines,
          restaurants: search.restaurants.map((r) => ({
            id: r.id,
            name: r.name,
            city: r.city,
            cuisine: r.cuisine,
            description: r.description,
            rating: r.rating,
            open_hours: r.openHours,
            is_open: r.isOpen,
            price_band: r.priceBand,
            estimated_eta_minutes: r.estimatedEtaMinutes,
            min_safe_dish_price: r.minSafeDishPrice,
            matching_dish_count: r.matchingDishCount,
            sample_dishes: r.sampleDishes.map((d) => ({
              id: d.id,
              name: d.name,
              price: d.price,
              veg_type: d.vegType,
              jain_friendly: d.jainFriendly,
              spice_level: d.spiceLevel,
              allergens: d.allergens,
              eta_minutes: d.etaMinutes,
              rating: d.rating,
            })),
          })),
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      description:
        "Fetch a restaurant's menu by restaurant_id (e.g. R001) with per-dish ETA and safety flags for the current user's diet and allergens.",
      inputSchema: {
        restaurant_id: z.string().min(1).describe("Restaurant ID such as R001"),
        safe_only: z
          .boolean()
          .optional()
          .describe(
            "If true, omit dishes that violate the user's diet or allergens",
          ),
        max_price: z.number().int().positive().optional(),
        max_eta_minutes: z.number().int().positive().optional(),
        min_spice: z.number().int().min(0).max(5).optional(),
        max_spice: z.number().int().min(0).max(5).optional(),
        query: z.string().optional().describe("Filter menu items by dish name"),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          price_band: z.number(),
          travel_minutes: z.number(),
        }),
        dishes: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            veg_type: z.string(),
            jain_friendly: z.boolean(),
            spice_level: z.number(),
            allergens: z.array(z.string()),
            price: z.number(),
            prep_minutes: z.number(),
            eta_minutes: z.number(),
            rating: z.number(),
            safe_for_user: z.boolean(),
            blocked_reason: z.string().nullable(),
          }),
        ),
      },
    },
    async (args) => {
      try {
        const menu = await getRestaurantMenu(user, args.restaurant_id, {
          safeOnly: args.safe_only,
          maxPrice: args.max_price,
          maxEtaMinutes: args.max_eta_minutes,
          minSpice: args.min_spice,
          maxSpice: args.max_spice,
          query: args.query,
        });

        return okResult({
          restaurant: {
            id: menu.restaurant.id,
            name: menu.restaurant.name,
            city: menu.restaurant.city,
            cuisine: menu.restaurant.cuisine,
            description: menu.restaurant.description,
            rating: menu.restaurant.rating,
            open_hours: menu.restaurant.openHours,
            is_open: menu.restaurant.isOpen,
            price_band: menu.restaurant.priceBand,
            travel_minutes: menu.restaurant.travelMinutes,
          },
          dishes: menu.dishes.map((d) => ({
            id: d.id,
            name: d.name,
            veg_type: d.vegType,
            jain_friendly: d.jainFriendly,
            spice_level: d.spiceLevel,
            allergens: d.allergens,
            price: d.price,
            prep_minutes: d.prepMinutes,
            eta_minutes: d.etaMinutes,
            rating: d.rating,
            safe_for_user: d.safeForUser,
            blocked_reason: d.blockedReason,
          })),
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add or update a dish in the authenticated user's cart. Strictly blocks closed restaurants, diet violations, and user allergens in server code. Set quantity=0 to remove a dish, or mode='set' to replace its quantity.",
      inputSchema: {
        dish_id: z.string().min(1).describe("Dish ID such as D0001"),
        quantity: z
          .number()
          .int()
          .min(0)
          .default(1)
          .describe("Quantity to add (or set); 0 removes the dish"),
        mode: z
          .enum(["add", "set"])
          .optional()
          .describe(
            "'add' increments quantity (default); 'set' sets exact quantity",
          ),
        clear_existing: z
          .boolean()
          .optional()
          .describe(
            "Set true to replace cart items when switching restaurants",
          ),
      },
      outputSchema: cartOutputShape,
    },
    async (args) => {
      try {
        const cart = await addToCart(user, {
          dishId: args.dish_id,
          quantity: args.quantity,
          mode: args.mode,
          clearExisting: args.clear_existing,
        });
        return okResult(formatCart(cart));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      description:
        "View the authenticated user's current cart, total amount, ETA, and budget/high-value flags.",
      inputSchema: {},
      outputSchema: cartOutputShape,
    },
    async () => {
      try {
        const cart = await viewCart(user);
        return okResult(formatCart(cart));
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      description:
        "Re-validate the user's cart and generate a short-lived confirmation_id required by place_order. Always show this preview to the user and wait for explicit approval before placing the order.",
      inputSchema: {},
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          is_open: z.boolean(),
        }),
        items: z.array(cartItemSchema),
        total_amount: z.number(),
        delivery_address: z.string(),
        eta_minutes: z.number(),
        exceeds_budget: z.boolean(),
        requires_high_value_confirm: z.boolean(),
        warnings: z.array(z.string()),
      },
    },
    async () => {
      try {
        const preview = await previewOrder(user);
        return okResult({
          confirmation_id: preview.confirmationId,
          expires_at: preview.expiresAt,
          restaurant: {
            id: preview.restaurant!.id,
            name: preview.restaurant!.name,
            city: preview.restaurant!.city,
            cuisine: preview.restaurant!.cuisine,
            is_open: preview.restaurant!.isOpen,
          },
          items: preview.items.map((i) => ({
            dish_id: i.dishId,
            name: i.name,
            price: i.price,
            quantity: i.quantity,
            line_total: i.lineTotal,
            veg_type: i.vegType,
            jain_friendly: i.jainFriendly,
            spice_level: i.spiceLevel,
            allergens: i.allergens,
            prep_minutes: i.prepMinutes,
          })),
          total_amount: preview.totalAmount,
          delivery_address: preview.deliveryAddress,
          eta_minutes: preview.etaMinutes,
          exceeds_budget: preview.exceedsBudget,
          requires_high_value_confirm: preview.requiresHighValueConfirm,
          warnings: preview.warnings,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a valid, unexpired, unused confirmation_id from preview_order. Orders above ₹2,000 require confirm_high_value=true after explicit second confirmation from the user.",
      inputSchema: {
        confirmation_id: z
          .string()
          .min(1)
          .describe("Confirmation ID returned by preview_order"),
        confirm_high_value: z
          .boolean()
          .optional()
          .describe(
            "Must be true for orders above ₹2,000 after explicit second confirmation",
          ),
      },
      outputSchema: {
        order_id: z.string(),
        status: z.string(),
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
        }),
        items: z.array(
          z.object({
            dish_id: z.string(),
            name: z.string(),
            price: z.number(),
            quantity: z.number(),
          }),
        ),
        total_amount: z.number(),
        delivery_address: z.string(),
        eta_minutes: z.number(),
        created_at: z.string(),
      },
    },
    async (args) => {
      try {
        const order = await placeOrder(user, {
          confirmationId: args.confirmation_id,
          confirmHighValue: args.confirm_high_value,
        });
        return okResult({
          order_id: order.orderId,
          status: order.status,
          restaurant: {
            id: order.restaurant!.id,
            name: order.restaurant!.name,
            city: order.restaurant!.city,
          },
          items: order.items.map((i) => ({
            dish_id: i.dishId,
            name: i.name,
            price: i.price,
            quantity: i.quantity,
          })),
          total_amount: order.totalAmount,
          delivery_address: order.deliveryAddress,
          eta_minutes: order.etaMinutes,
          created_at: order.createdAt,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      description:
        "Check live status and ETA of an order. If order_id is omitted, returns the authenticated user's most recent order.",
      inputSchema: {
        order_id: z
          .string()
          .optional()
          .describe("Order UUID (optional; defaults to latest order)"),
      },
      outputSchema: {
        order_id: z.string(),
        status: z.string(),
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
        }),
        items: z.array(
          z.object({
            dish_id: z.string(),
            name: z.string(),
            price: z.number(),
            quantity: z.number(),
          }),
        ),
        total_amount: z.number(),
        delivery_address: z.string(),
        eta_minutes: z.number(),
        created_at: z.string(),
        updated_at: z.string(),
      },
    },
    async (args) => {
      try {
        const tracked = await trackOrder(user, args.order_id);
        return okResult({
          order_id: tracked.orderId,
          status: tracked.status,
          restaurant: tracked.restaurant,
          items: tracked.items.map((i) => ({
            dish_id: i.dishId,
            name: i.name,
            price: i.price,
            quantity: i.quantity,
          })),
          total_amount: tracked.totalAmount,
          delivery_address: tracked.deliveryAddress,
          eta_minutes: tracked.etaMinutes,
          created_at: tracked.createdAt,
          updated_at: tracked.updatedAt,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order belonging to the authenticated user (allowed while status is PLACED, ACCEPTED, or PREPARING).",
      inputSchema: {
        order_id: z.string().min(1).describe("Order UUID to cancel"),
      },
      outputSchema: {
        order_id: z.string(),
        status: z.string(),
        message: z.string(),
        updated_at: z.string(),
      },
    },
    async (args) => {
      try {
        const cancelled = await cancelOrder(user, args.order_id);
        return okResult({
          order_id: cancelled.orderId,
          status: cancelled.status,
          message: cancelled.message,
          updated_at: cancelled.updatedAt,
        });
      } catch (err) {
        return errResult(err);
      }
    },
  );

  return server;
}
