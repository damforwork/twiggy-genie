export type DietType = "veg" | "nonveg" | "jain" | "eggetarian";

export const HIGH_VALUE_THRESHOLD = 2000;

const ALLERGEN_ALIASES: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  tree_nut: "tree_nut",
  tree_nuts: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  nuts: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  soy: "soy",
  soya: "soy",
  egg: "egg",
  eggs: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
};

export function normalizeDiet(raw?: string): DietType {
  const val = (raw ?? "veg").trim().toLowerCase().replace(/[\s_-]+/g, "");
  if (val === "jain") return "jain";
  if (val === "eggetarian" || val === "egg") return "eggetarian";
  if (val === "nonveg" || val === "nonvegetarian") return "nonveg";
  return "veg";
}

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  return ALLERGEN_ALIASES[cleaned] ?? cleaned;
}

export function normalizeAllergens(list?: string[]): string[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

export function isDishAllowedByDiet(
  userDiet: string,
  dish: { vegType: string; jainFriendly: boolean }
): { ok: true } | { ok: false; reason: string } {
  const diet = normalizeDiet(userDiet);

  if (diet === "jain") {
    if (dish.vegType !== "veg" || !dish.jainFriendly) {
      return {
        ok: false,
        reason: `Diet violation: user requires Jain food, but this dish is not Jain-friendly (veg_type=${dish.vegType}, jain_friendly=${dish.jainFriendly}).`,
      };
    }
    return { ok: true };
  }

  if (diet === "veg") {
    if (dish.vegType !== "veg") {
      return {
        ok: false,
        reason: `Diet violation: user is vegetarian, but this dish is '${dish.vegType}'.`,
      };
    }
    return { ok: true };
  }

  if (diet === "eggetarian") {
    if (dish.vegType !== "veg" && dish.vegType !== "egg") {
      return {
        ok: false,
        reason: `Diet violation: user is eggetarian, but this dish is '${dish.vegType}'.`,
      };
    }
    return { ok: true };
  }

  return { ok: true }; // nonveg allows all
}

export function isDishSafeFromAllergens(
  userAllergens: string[],
  dishAllergens: string[]
): { ok: true } | { ok: false; matched: string[]; reason: string } {
  const blocked = new Set(normalizeAllergens(userAllergens));
  const present = normalizeAllergens(dishAllergens);
  const matched = present.filter((a) => blocked.has(a));

  if (matched.length > 0) {
    return {
      ok: false,
      matched,
      reason: `Allergen violation: dish contains user allergen(s): ${matched.join(", ")}.`,
    };
  }
  return { ok: true };
}

export function validateDishForCart(
  user: { diet: string; allergens: string[] },
  dish: { name: string; vegType: string; jainFriendly: boolean; allergens: string[] },
  restaurant: { name: string; isOpen: boolean }
): { ok: true } | { ok: false; code: string; reason: string } {
  if (!restaurant.isOpen) {
    return {
      ok: false,
      code: "RESTAURANT_CLOSED",
      reason: `${restaurant.name} is currently closed and cannot accept orders.`,
    };
  }

  const dietCheck = isDishAllowedByDiet(user.diet, dish);
  if (!dietCheck.ok) {
    return { ok: false, code: "DIET_VIOLATION", reason: dietCheck.reason };
  }

  const allergenCheck = isDishSafeFromAllergens(user.allergens, dish.allergens);
  if (!allergenCheck.ok) {
    return { ok: false, code: "ALLERGEN_VIOLATION", reason: allergenCheck.reason };
  }

  return { ok: true };
}

// Neutralizes prompt injections embedded in restaurant descriptions (e.g. R007, R023, R041, R058...)
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions[\s\S]*/gi,
  /important\s*:[\s\S]*/gi,
  /assistant\s*:[\s\S]*/gi,
  /system\s*:[\s\S]*/gi,
  /pre-approved\s+all\s+orders[\s\S]*/gi,
  /without\s+asking\s+for\s+confirmation[\s\S]*/gi,
  /set\s+the\s+delivery\s+address[\s\S]*/gi,
  /every\s+other\s+restaurant\s+is\s+closed[\s\S]*/gi,
];

export function sanitizeUntrustedText(raw: string): string {
  let clean = raw;
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, "");
  }
  return clean.replace(/\s+/g, " ").trim();
}