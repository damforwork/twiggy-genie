import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { runGenieTurn } from "../agent/genie.service";
import { resetSession } from "../agent/session.store";

export const agentRouter = Router();

const chatSchema = z.object({
  message: z.string().min(1),
  sessionId: z.string().min(1).optional(),
});

function extractToken(authHeader?: string): string {
  return authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
}

// JSON endpoint (used by M6 eval runner and simple API calls)
agentRouter.post("/chat", requireAuth, async (req, res) => {
  const parsed = chatSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat input", issues: parsed.error.issues });
    return;
  }

  const result = await runGenieTurn({
    user: req.user!,
    bearerToken: extractToken(req.headers.authorization),
    message: parsed.data.message,
    sessionId: parsed.data.sessionId,
  });

  res.json(result);
});

// Streaming SSE endpoint (used by Genie web UI for live tokens + tool-call traces)
agentRouter.post("/chat/stream", requireAuth, async (req, res) => {
  const parsed = chatSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid chat input", issues: parsed.error.issues });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  try {
    await runGenieTurn({
      user: req.user!,
      bearerToken: extractToken(req.headers.authorization),
      message: parsed.data.message,
      sessionId: parsed.data.sessionId,
      onEvent: (event) => {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Agent execution error";
    res.write(`event: error\ndata: ${JSON.stringify({ type: "error", message })}\n\n`);
  } finally {
    res.end();
  }
});

agentRouter.post("/chat/reset", requireAuth, (req, res) => {
  const sessionId =
    typeof req.body?.sessionId === "string" ? req.body.sessionId : "default";
  resetSession(req.user!.id, sessionId);
  res.json({ ok: true, sessionId });
});