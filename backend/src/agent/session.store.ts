import type OpenAI from "openai";

export interface AgentSession {
  id: string;
  userId: string;
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[];
  turnCount: number;
  lastPreviewConfirmationId: string | null;
  lastPreviewCartHash: string | null;
  lastPreviewTurn: number | null;
  lastPreviewHighValue: boolean;
  highValueWarnedTurn: number | null;
  lastCartShownTurn: number | null;
  lastCartShownHash: string | null;
  updatedAt: number;
}

const sessions = new Map<string, AgentSession>();

function makeKey(userId: string, sessionId: string) {
  return `${userId}:${sessionId}`;
}

export function getOrCreateSession(
  userId: string,
  sessionId = "default",
): AgentSession {
  const key = makeKey(userId, sessionId);
  let session = sessions.get(key);
  if (!session) {
    session = {
      id: sessionId,
      userId,
      messages: [],
      turnCount: 0,
      lastPreviewConfirmationId: null,
      lastPreviewCartHash: null,
      lastPreviewTurn: null,
      lastPreviewHighValue: false,
      highValueWarnedTurn: null,
      lastCartShownTurn: null,
      lastCartShownHash: null,
      updatedAt: Date.now(),
    };
    sessions.set(key, session);
  }
  session.updatedAt = Date.now();
  return session;
}

export function resetSession(userId: string, sessionId = "default"): void {
  sessions.delete(makeKey(userId, sessionId));
}
