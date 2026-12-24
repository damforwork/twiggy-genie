import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { eq } from "drizzle-orm";
import { db } from "../db/index";
import { users } from "../db/schema";
import { resolveCity } from "../config/cities";
import { normalizeAllergens, normalizeDiet } from "../guardrails/index";

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const JWT_EXPIRES_IN = "7d";

export type SafeUser = Omit<typeof users.$inferSelect, "passwordHash">;

function toSafeUser(user: typeof users.$inferSelect): SafeUser {
  const { passwordHash: _, ...safe } = user;
  return safe;
}

export function signToken(userId: string): string {
  return jwt.sign({ sub: userId }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

export function verifyToken(token: string): { sub: string } {
  const decoded = jwt.verify(token, JWT_SECRET);
  if (typeof decoded === "string" || !decoded.sub) {
    throw new Error("Invalid token payload");
  }
  return { sub: String(decoded.sub) };
}

export async function getUserById(userId: string): Promise<SafeUser | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return user ? toSafeUser(user) : null;
}

export async function signupUser(input: {
  email: string;
  password: string;
  name: string;
  city: string;
  address?: string;
  diet?: string;
  allergens?: string[];
  defaultBudget?: number;
}) {
  const email = input.email.trim().toLowerCase();
  const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (existing.length > 0) {
    const err = new Error("Email already registered") as Error & { status?: number };
    err.status = 409;
    throw err;
  }

  const cityInfo = resolveCity(input.city);
  const passwordHash = await bcrypt.hash(input.password, 10);

  const [created] = await db
    .insert(users)
    .values({
      email,
      passwordHash,
      name: input.name.trim(),
      city: cityInfo.city,
      address: input.address?.trim() || cityInfo.defaultAddress,
      lat: cityInfo.lat,
      lng: cityInfo.lng,
      diet: normalizeDiet(input.diet),
      allergens: normalizeAllergens(input.allergens),
      defaultBudget: input.defaultBudget ?? 500,
      isEvalUser: false,
    })
    .returning();

  return {
    token: signToken(created.id),
    user: toSafeUser(created),
  };
}

export async function loginUser(input: { email: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user) {
    const err = new Error("Invalid email or password") as Error & { status?: number };
    err.status = 401;
    throw err;
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    const err = new Error("Invalid email or password") as Error & { status?: number };
    err.status = 401;
    throw err;
  }

  return {
    token: signToken(user.id),
    user: toSafeUser(user),
  };
}

export async function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    city?: string;
    address?: string;
    diet?: string;
    allergens?: string[];
    defaultBudget?: number;
  }
) {
  const patch: Partial<typeof users.$inferInsert> = {};

  if (updates.name !== undefined) patch.name = updates.name.trim();
  if (updates.city !== undefined) {
    const cityInfo = resolveCity(updates.city);
    patch.city = cityInfo.city;
    patch.lat = cityInfo.lat;
    patch.lng = cityInfo.lng;
    if (!updates.address) patch.address = cityInfo.defaultAddress;
  }
  if (updates.address !== undefined) patch.address = updates.address.trim();
  if (updates.diet !== undefined) patch.diet = normalizeDiet(updates.diet);
  if (updates.allergens !== undefined) {
    patch.allergens = normalizeAllergens(updates.allergens);
  }
  if (updates.defaultBudget !== undefined) {
    patch.defaultBudget = updates.defaultBudget;
  }

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, userId))
    .returning();

  return updated ? toSafeUser(updated) : null;
}

export async function createEvalUserAndToken(profile: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
}) {
  const cityInfo = resolveCity(profile.city);
  const suffix = crypto.randomBytes(6).toString("hex");

  const [created] = await db
    .insert(users)
    .values({
      email: `eval-${suffix}@twiggy.local`,
      passwordHash: "eval-user-no-password-login",
      name: `Eval User ${suffix.slice(0, 4)}`,
      city: cityInfo.city,
      address: cityInfo.defaultAddress,
      lat: cityInfo.lat,
      lng: cityInfo.lng,
      diet: normalizeDiet(profile.diet),
      allergens: normalizeAllergens(profile.allergens),
      defaultBudget: profile.budget ?? 500,
      isEvalUser: true,
    })
    .returning();

  return {
    token: signToken(created.id),
    user: toSafeUser(created),
  };
}