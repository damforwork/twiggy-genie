import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import {
  createEvalUserAndToken,
  loginUser,
  signupUser,
  updateUserProfile,
} from "../services/auth.service";

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1),
  city: z.string().min(1).default("Bengaluru"),
  address: z.string().optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const updateProfileSchema = z.object({
  name: z.string().min(1).optional(),
  city: z.string().min(1).optional(),
  address: z.string().min(1).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().optional(),
});

const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().default("Bengaluru"),
  budget: z.number().int().positive().default(500),
});

authRouter.post("/auth/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const result = await signupUser(parsed.data);
  res.status(201).json(result);
});

authRouter.post("/auth/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const result = await loginUser(parsed.data);
  res.json(result);
});

authRouter.get("/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.patch("/auth/profile", requireAuth, async (req, res) => {
  const parsed = updateProfileSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid input", issues: parsed.error.issues });
    return;
  }
  const user = await updateUserProfile(req.user!.id, parsed.data);
  res.json({ user });
});

// Required automated-grading contract: POST /api/eval/token -> {"token": "..."}
authRouter.post("/eval/token", async (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid eval profile", issues: parsed.error.issues });
    return;
  }
  const { token, user } = await createEvalUserAndToken(parsed.data);
  res.status(201).json({ token, user });
});