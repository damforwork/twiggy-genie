import { Router, type Request, type Response } from "express";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { authenticateBearerToken } from "../middleware/auth";
import { createTwiggyMcpServer } from "./server";

export const mcpRouter = Router();

mcpRouter.post("/", async (req: Request, res: Response) => {
  const user = await authenticateBearerToken(req.headers.authorization);
  if (!user) {
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Unauthorized: valid Bearer token required" },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // Stateless per-request isolation
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[MCP Error]", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error" },
        id: null,
      });
    }
  }
});

// Stateless Streamable HTTP does not keep standalone GET/DELETE sessions
const methodNotAllowed = (_req: Request, res: Response) => {
  res.status(405).json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Method not allowed on stateless MCP endpoint." },
    id: null,
  });
};

mcpRouter.get("/", methodNotAllowed);
mcpRouter.delete("/", methodNotAllowed);