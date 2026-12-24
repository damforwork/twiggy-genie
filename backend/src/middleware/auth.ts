import type { NextFunction, Request, Response } from "express";
import { getUserById, verifyToken, type SafeUser } from "../services/auth.service";

declare global {
  namespace Express {
    interface Request {
      user?: SafeUser;
    }
  }
}

export async function authenticateBearerToken(
  authHeader?: string
): Promise<SafeUser | null> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const { sub } = verifyToken(token);
    return await getUserById(sub);
  } catch {
    return null;
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const user = await authenticateBearerToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: "Unauthorized: valid Bearer token required" });
    return;
  }
  req.user = user;
  next();
}