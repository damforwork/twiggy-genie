import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { mcpRouter } from "./mcp/routes";
import { authRouter } from "./routes/auth.routes";
import { commerceRouter } from "./routes/commerce.routes";
import { DomainError } from "./services/cart.service";
import { agentRouter } from "./routes/agent.routes";

const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.use(
  cors({
    origin: true,
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Accept",
      "Mcp-Session-Id",
      "Mcp-Protocol-Version",
    ],
    exposedHeaders: ["Mcp-Session-Id"],
  })
);
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "twiggy-genie-backend" });
});

app.use("/api", authRouter);
app.use("/api", commerceRouter);
app.use("/api", agentRouter);
app.use("/mcp", mcpRouter);

app.use(
  (
    err: Error & { status?: number },
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    if (err instanceof DomainError) {
      res.status(err.status).json({
        error: err.message,
        code: err.code,
        details: err.details,
      });
      return;
    }
    const status =
      err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error("[Server Error]", err);
    res.status(status).json({ error: err.message || "Internal server error" });
  }
);

app.listen(PORT, () => {
  console.log(`Twiggy Genie backend listening on http://localhost:${PORT}`);
  console.log(`MCP Streamable HTTP endpoint ready at http://localhost:${PORT}/mcp`);
});