import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { authRouter } from "./routes/auth.routes";

const app = express();
const PORT = Number(process.env.PORT) || 4000;

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "twiggy-genie-backend" });
});

app.use("/api", authRouter);

// Centralized Express 5 error handler
app.use(
  (
    err: Error & { status?: number },
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    if (status === 500) console.error("[Server Error]", err);
    res.status(status).json({ error: err.message || "Internal server error" });
  }
);

app.listen(PORT, () => {
  console.log(`Twiggy Genie backend listening on http://localhost:${PORT}`);
});