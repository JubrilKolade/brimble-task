import { Router, Request, Response } from "express";
import { queries } from "../db/index.js";
import { logBus } from "../logBus.js";

const router = Router();

/**
 * GET /deployments/:id/logs
 *
 * Returns all persisted logs as JSON (for initial load / history).
 */
router.get("/:id/logs", (req: Request, res: Response) => {
  const deployment = queries.getDeploymentById.get(req.params.id);
  if (!deployment) {
    res.status(404).json({ error: "Deployment not found" });
    return;
  }

  const logs = queries.getLogsByDeploymentId.all(req.params.id);
  res.json(logs);
});

/**
 * GET /deployments/:id/logs/stream
 *
 * SSE endpoint. Replays all persisted logs first, then streams live lines
 * as they arrive from the pipeline. Closes automatically when the pipeline
 * emits a `done` event, or stays open for long-running deployments.
 */
router.get("/:id/logs/stream", (req: Request, res: Response) => {
  const { id } = req.params;

  const deployment = queries.getDeploymentById.get(id);
  if (!deployment) {
    res.status(404).json({ error: "Deployment not found" });
    return;
  }

  // ── SSE headers ──────────────────────────────────────────────────────────
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // disable nginx/caddy buffering
  res.flushHeaders();

  const send = (data: object) => {
    res.write(`data: ${JSON.stringify(data)}\n\n`);
    // @ts-ignore – res.flush exists when compression middleware is present
    if (typeof res.flush === "function") res.flush();
  };

  // ── Replay persisted logs ────────────────────────────────────────────────
  const existing = queries.getLogsByDeploymentId.all(id);
  for (const entry of existing) {
    send({ line: entry.line, stream: entry.stream, ts: entry.ts });
  }

  // If the deployment is already terminal, close immediately after replay
  const terminalStatuses = ["running", "failed", "stopped"];
  if (terminalStatuses.includes(deployment.status)) {
    send({ type: "done" });
    res.end();
    return;
  }

  // ── Subscribe to live logs ───────────────────────────────────────────────
  const unsubLogs = logBus.subscribe(id, (entry) => {
    send({ line: entry.line, stream: entry.stream, ts: entry.ts });
  });

  const unsubDone = logBus.onDone(id, () => {
    send({ type: "done" });
    res.end();
    cleanup();
  });

  // Heartbeat to keep the connection alive through proxies
  const heartbeat = setInterval(() => {
    res.write(": heartbeat\n\n");
  }, 15_000);

  function cleanup() {
    unsubLogs();
    unsubDone();
    clearInterval(heartbeat);
  }

  // Clean up when client disconnects
  req.on("close", cleanup);
});

export default router;
