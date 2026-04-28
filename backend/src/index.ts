import express from "express";
import cors from "cors";
import deploymentsRouter from "./routes/deployments.js";
import logsRouter from "./routes/logs.js";

const app = express();
const PORT = parseInt(process.env.PORT || "3000", 10);

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors({ origin: "*" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Health check ──────────────────────────────────────────────────────────────
app.get("/health", (_req, res) => {
  res.json({ status: "ok", ts: new Date().toISOString() });
});

// ── Routes ────────────────────────────────────────────────────────────────────
// Logs stream is nested under /deployments/:id/logs/stream
// Mount logs router first so /:id/logs/* doesn't get swallowed by deployments /:id
app.use("/api/deployments", logsRouter);
app.use("/api/deployments", deploymentsRouter);

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Brimble backend listening on :${PORT}`);
});

export default app;
