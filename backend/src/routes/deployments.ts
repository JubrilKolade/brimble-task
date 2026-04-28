import { Router, Request, Response } from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import { v4 as uuidv4 } from "uuid";
import { queries } from "../db/index.js";
import { runPipeline, runRollback } from "../pipeline.js";

const router = Router();

const UPLOAD_DIR = process.env.UPLOAD_DIR || "/tmp/brimble-uploads";
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 100 * 1024 * 1024 },
});

// GET /deployments
router.get("/", (_req: Request, res: Response) => {
  res.json(queries.getAllDeployments.all());
});

// GET /deployments/:id
router.get("/:id", (req: Request, res: Response) => {
  const deployment = queries.getDeploymentById.get(req.params.id);
  if (!deployment) { res.status(404).json({ error: "Deployment not found" }); return; }
  res.json(deployment);
});

// GET /deployments/:id/history  — list all image tags ever built for this source
router.get("/:id/history", (req: Request, res: Response) => {
  const deployment = queries.getDeploymentById.get(req.params.id);
  if (!deployment) { res.status(404).json({ error: "Deployment not found" }); return; }
  const history = queries.getImageHistoryBySource.all(deployment.source);
  res.json(history);
});

// POST /deployments  — create from git URL
router.post("/", (req: Request, res: Response) => {
  const { gitUrl, name } = req.body as { gitUrl?: string; name?: string };
  if (!gitUrl) { res.status(400).json({ error: "gitUrl is required" }); return; }

  const id = uuidv4();
  const deploymentName = name || gitUrl.split("/").pop()?.replace(".git", "") || id;
  const [deployment] = queries.insertDeployment.all(id, deploymentName, gitUrl);
  if (!deployment) { res.status(500).json({ error: "Failed to create deployment" }); return; }

  runPipeline(id, gitUrl).catch(console.error);
  res.status(201).json(deployment);
});

// POST /deployments/upload
router.post("/upload", upload.single("archive"), (req: Request, res: Response) => {
  if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }

  const { name } = req.body as { name?: string };
  const id = uuidv4();
  const deploymentName = name || `upload-${id.slice(0, 8)}`;
  const [deployment] = queries.insertDeployment.all(id, deploymentName, "upload");
  if (!deployment) { res.status(500).json({ error: "Failed to create deployment" }); return; }

  runPipeline(id, "upload", req.file.path).catch(console.error);
  res.status(201).json(deployment);
});

// POST /deployments/:id/redeploy  — rebuild from source
router.post("/:id/redeploy", (req: Request, res: Response) => {
  const deployment = queries.getDeploymentById.get(req.params.id);
  if (!deployment) { res.status(404).json({ error: "Deployment not found" }); return; }

  const id = uuidv4();
  const [newDeployment] = queries.insertDeployment.all(
    id,
    `${deployment.name}-redeploy`,
    deployment.source
  );
  if (!newDeployment) { res.status(500).json({ error: "Failed to create redeployment" }); return; }

  runPipeline(id, deployment.source).catch(console.error);
  res.status(201).json(newDeployment);
});

// POST /deployments/:id/rollback  — run a specific previous image tag (no rebuild)
router.post("/:id/rollback", (req: Request, res: Response) => {
  const deployment = queries.getDeploymentById.get(req.params.id);
  if (!deployment) { res.status(404).json({ error: "Deployment not found" }); return; }

  const { imageTag } = req.body as { imageTag?: string };
  if (!imageTag) { res.status(400).json({ error: "imageTag is required" }); return; }

  // Verify this tag exists in our history for this source
  const historyEntry = queries.getImageHistoryByTag.get(imageTag);
  if (!historyEntry || historyEntry.source !== deployment.source) {
    res.status(400).json({ error: "Image tag not found in history for this deployment" });
    return;
  }

  const id = uuidv4();
  const [newDeployment] = queries.insertDeployment.all(
    id,
    `${deployment.name}-rollback`,
    deployment.source
  );
  if (!newDeployment) { res.status(500).json({ error: "Failed to create rollback deployment" }); return; }

  runRollback(id, deployment.source, imageTag).catch(console.error);
  res.status(201).json(newDeployment);
});

// DELETE /deployments/:id
router.delete("/:id", async (req: Request, res: Response) => {
  const deployment = queries.getDeploymentById.get(req.params.id);
  if (!deployment) { res.status(404).json({ error: "Deployment not found" }); return; }

  if (deployment.container_id) {
    try {
      const { exec } = await import("child_process");
      const { promisify } = await import("util");
      const execAsync = promisify(exec);
      // Graceful stop — send SIGTERM, wait up to 30s before SIGKILL
      await execAsync(`docker stop --time=30 ${deployment.container_id}`);
      await execAsync(`docker rm ${deployment.container_id}`);
    } catch (err) {
      console.error("Failed to stop container:", err);
    }
  }

  queries.updateDeploymentStatus.run("stopped", req.params.id);
  res.json({ success: true });
});

export default router;
