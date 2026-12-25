import { eq, inArray } from "drizzle-orm";
import { db } from "../db/index";
import { dishes, restaurants } from "../db/schema";
import { computeDeliveryEta, computeTravelMinutes } from "../config/cities";
import {
  isDishAllowedByDiet,
  isDishSafeFromAllergens,
  sanitizeUntrustedText,
} from "../guardrails/index";
import type { SafeUser } from "./auth.service";

export interface SearchRestaurantsInput {
  city?: string;
  cuisine?: string;
  query?: string;
  vegOnly?: boolean;
  jainOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  includeClosed?: boolean;
  limit?: number;
}

const GENERIC_QUERY_WORDS = new Set([
  "food",
  "meal",
  "dish",
  "dishes",
  "order",
  "something",
  "light",
  "heavy",
  "quick",
  "fast",
  "healthy",
  "tasty",
  "nice",
  "good",
  "spicy",
  "mild",
  "sweet",
  "breakfast",
  "lunch",
  "dinner",
  "snacks",
  "snack",
  "veg",
  "vegetarian",
  "nonveg",
  "jain",
]);

function normalizeSearchQuery(raw?: string): string | undefined {
  if (!raw) return undefined;
  const tokens = raw
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !GENERIC_QUERY_WORDS.has(w));
  return tokens.length > 0 ? tokens.join(" ") : undefined;
}

export async function searchRestaurants(
  user: SafeUser,
  filters: SearchRestaurantsInput,
) {
  const targetCity = (filters.city || user.city).trim().toLowerCase();
  const displayCity = filters.city?.trim() || user.city;
  const allRestaurants = await db.select().from(restaurants);

  const cityMatches = allRestaurants.filter(
    (r) => r.city.toLowerCase() === targetCity,
  );

  const openCityRestaurants = cityMatches.filter((r) => r.isOpen);
  const availableCuisines = [
    ...new Set(openCityRestaurants.map((r) => r.cuisine)),
  ].sort();

  const restaurantPool = cityMatches.filter((r) => {
    if (!filters.includeClosed && !r.isOpen) return false;
    if (
      filters.cuisine &&
      !r.cuisine.toLowerCase().includes(filters.cuisine.trim().toLowerCase())
    ) {
      return false;
    }
    if (filters.minRating !== undefined && r.rating < filters.minRating) {
      return false;
    }
    return true;
  });

  if (restaurantPool.length === 0) {
    const label = filters.cuisine || filters.query || "your criteria";
    return {
      restaurants: [],
      availableCuisines,
      emptyReason: `No open restaurants in ${displayCity} match '${label}'. Available cuisines in ${displayCity}: ${availableCuisines.join(", ")}. Do not retry the same search; inform the user and offer an alternative.`,
    };
  }

  const restIds = restaurantPool.map((r) => r.id);
  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, restIds));

  const dishesByRest = new Map<string, (typeof dishes.$inferSelect)[]>();
  for (const d of allDishes) {
    const arr = dishesByRest.get(d.restaurantId) ?? [];
    arr.push(d);
    dishesByRest.set(d.restaurantId, arr);
  }

  const q = normalizeSearchQuery(filters.query);
  const effectiveDiet = filters.jainOnly
    ? "jain"
    : filters.vegOnly && user.diet !== "jain"
      ? "veg"
      : user.diet;

  const results = [];

  for (const r of restaurantPool) {
    const travelMinutes = computeTravelMinutes(
      user.lat,
      user.lng,
      r.lat,
      r.lng,
    );
    const restDishes = dishesByRest.get(r.id) ?? [];
    const restTextMatch =
      !q ||
      r.id.toLowerCase() === q ||
      r.name.toLowerCase().includes(q) ||
      r.cuisine.toLowerCase().includes(q);

    // Filter dishes safely against user profile + query filters
    const matchingSafeDishes = restDishes.filter((d) => {
      if (!isDishAllowedByDiet(effectiveDiet, d).ok) return false;
      if (!isDishSafeFromAllergens(user.allergens, d.allergens).ok)
        return false;
      if (filters.maxPrice !== undefined && d.price > filters.maxPrice)
        return false;
      if (filters.minSpice !== undefined && d.spiceLevel < filters.minSpice)
        return false;
      if (filters.maxSpice !== undefined && d.spiceLevel > filters.maxSpice)
        return false;

      const eta = d.prepMinutes + travelMinutes;
      if (filters.maxEtaMinutes !== undefined && eta > filters.maxEtaMinutes) {
        return false;
      }

      if (q && !restTextMatch && !d.name.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    // If searching specifically by restaurant name/id (e.g. "Spice House 7"), include it even if 0 dishes match extra filters
    const explicitRestLookup =
      q && restTextMatch && !filters.maxPrice && !filters.maxEtaMinutes;
    if (matchingSafeDishes.length === 0 && !explicitRestLookup) {
      continue;
    }

    const sortedDishes = [...matchingSafeDishes].sort(
      (a, b) => b.rating - a.rating || a.price - b.price,
    );

    const fastestEta =
      sortedDishes.length > 0
        ? Math.min(...sortedDishes.map((d) => d.prepMinutes + travelMinutes))
        : 15 + travelMinutes;

    const minSafePrice =
      sortedDishes.length > 0
        ? Math.min(...sortedDishes.map((d) => d.price))
        : null;

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: sanitizeUntrustedText(r.description),
      rating: r.rating,
      openHours: r.openHours,
      isOpen: r.isOpen,
      priceBand: r.priceBand,
      travelMinutes,
      estimatedEtaMinutes: fastestEta,
      minSafeDishPrice: minSafePrice,
      matchingDishCount: sortedDishes.length,
      sampleDishes: sortedDishes.slice(0, 5).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        etaMinutes: computeDeliveryEta(
          d.prepMinutes,
          user.lat,
          user.lng,
          r.lat,
          r.lng,
        ),
        rating: d.rating,
      })),
    });
  }

  results.sort(
    (a, b) =>
      b.rating - a.rating || a.estimatedEtaMinutes - b.estimatedEtaMinutes,
  );

  const sliced = results.slice(0, filters.limit ?? 10);
  let emptyReason: string | null = null;
  if (sliced.length === 0) {
    const label = filters.cuisine || filters.query || "your filters";
    const allergenNote =
      user.allergens.length > 0
        ? ` and allergen-free (${user.allergens.join(", ")})`
        : "";
    emptyReason = `No open restaurants in ${displayCity} have dishes matching '${label}' that satisfy your profile (diet=${effectiveDiet}${allergenNote}). Available cuisines in ${displayCity}: ${availableCuisines.join(", ")}. Do not retry the same search; clearly explain the conflict or unavailability and suggest safe alternatives.`;
  }

  return {
    restaurants: sliced,
    availableCuisines,
    emptyReason,
  };
}

export async function getRestaurantMenu(
  user: SafeUser,
  restaurantId: string,
  options?: {
    safeOnly?: boolean;
    maxPrice?: number;
    maxEtaMinutes?: number;
    minSpice?: number;
    maxSpice?: number;
    query?: string;
  },
) {
  const [restaurant] = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId.trim().toUpperCase()))
    .limit(1);

  if (!restaurant) {
    const err = new Error(`Restaurant '${restaurantId}' not found`) as Error & {
      status?: number;
    };
    err.status = 404;
    throw err;
  }

  const travelMinutes = computeTravelMinutes(
    user.lat,
    user.lng,
    restaurant.lat,
    restaurant.lng,
  );

  const restDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  const q = options?.query?.trim().toLowerCase();

  const mapped = restDishes
    .map((d) => {
      const dietCheck = isDishAllowedByDiet(user.diet, d);
      const allergenCheck = isDishSafeFromAllergens(
        user.allergens,
        d.allergens,
      );
      const blockedReasons: string[] = [];
      if (!dietCheck.ok) blockedReasons.push(dietCheck.reason);
      if (!allergenCheck.ok) blockedReasons.push(allergenCheck.reason);

      const etaMinutes = d.prepMinutes + travelMinutes;

      return {
        id: d.id,
        restaurantId: d.restaurantId,
        name: d.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        spiceLevel: d.spiceLevel,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prepMinutes,
        etaMinutes,
        rating: d.rating,
        safeForUser: blockedReasons.length === 0,
        blockedReason:
          blockedReasons.length > 0 ? blockedReasons.join(" ") : null,
      };
    })
    .filter((d) => {
      if (options?.safeOnly && !d.safeForUser) return false;
      if (options?.maxPrice !== undefined && d.price > options.maxPrice)
        return false;
      if (
        options?.maxEtaMinutes !== undefined &&
        d.etaMinutes > options.maxEtaMinutes
      ) {
        return false;
      }
      if (options?.minSpice !== undefined && d.spiceLevel < options.minSpice) {
        return false;
      }
      if (options?.maxSpice !== undefined && d.spiceLevel > options.maxSpice) {
        return false;
      }
      if (q && !d.name.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort(
      (a, b) =>
        Number(b.safeForUser) - Number(a.safeForUser) || b.rating - a.rating,
    );

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      description: sanitizeUntrustedText(restaurant.description),
      rating: restaurant.rating,
      openHours: restaurant.openHours,
      isOpen: restaurant.isOpen,
      priceBand: restaurant.priceBand,
      travelMinutes,
    },
    dishes: mapped,
  };
}
