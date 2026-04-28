import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import simpleGit from "simple-git";
import { db, queries } from "./db/index.js";
import { logBus, type LogLine } from "./logBus.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.WORK_DIR || path.join(__dirname, "../../workspace");
const CACHE_DIR = process.env.CACHE_DIR || path.join(__dirname, "../../cache");
const CADDY_ADMIN = process.env.CADDY_ADMIN_URL || "http://caddy:2019";
const HEALTH_CHECK_RETRIES = 10;
const HEALTH_CHECK_INTERVAL_MS = 2000;
const GRACEFUL_STOP_TIMEOUT_S = 30;

fs.mkdirSync(WORK_DIR, { recursive: true });
fs.mkdirSync(CACHE_DIR, { recursive: true });

// ── Helpers ──────────────────────────────────────────────────────────────────

function log(
  deploymentId: string,
  line: string,
  stream: LogLine["stream"] = "system"
) {
  const ts = new Date().toISOString();
  queries.insertLog.run(deploymentId, line, stream);
  logBus.publish(deploymentId, { line, stream, ts });
  console.log(`[${deploymentId}] [${stream}] ${line}`);
}

function setStatus(
  deploymentId: string,
  status: string,
  extra?: {
    image_tag?: string;
    port?: number;
    container_id?: string;
    url?: string;
    cache_key?: string;
  }
) {
  if (extra) {
    queries.updateDeploymentFull.run(
      status,
      extra.image_tag ?? null,
      extra.port ?? null,
      extra.container_id ?? null,
      extra.url ?? null,
      extra.cache_key ?? null,
      deploymentId
    );
  } else {
    queries.updateDeploymentStatus.run(status, deploymentId);
  }
}

function runCommand(
  deploymentId: string,
  cmd: string,
  args: string[],
  cwd: string,
  env?: Record<string, string>
): Promise<void> {
  return new Promise((resolve, reject) => {
    log(deploymentId, `$ ${cmd} ${args.join(" ")}`, "system");
    const proc = spawn(cmd, args, {
      cwd,
      shell: false,
      env: { ...process.env, ...env },
    });

    proc.stdout.on("data", (chunk: Buffer) =>
      chunk.toString().split("\n").filter(Boolean)
        .forEach((l) => log(deploymentId, l, "stdout"))
    );
    proc.stderr.on("data", (chunk: Buffer) =>
      chunk.toString().split("\n").filter(Boolean)
        .forEach((l) => log(deploymentId, l, "stderr"))
    );
    proc.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`Command exited with code ${code}`))
    );
    proc.on("error", reject);
  });
}

function captureCommand(cmd: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { cwd });
    let out = "";
    proc.stdout.on("data", (d: Buffer) => (out += d.toString()));
    proc.on("close", (code) =>
      code === 0 ? resolve(out.trim()) : reject(new Error(`exit ${code}`))
    );
    proc.on("error", reject);
  });
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function allocatePort(): number {
  const used = db
    .prepare<[], { port: number }>(
      `SELECT port FROM deployments WHERE port IS NOT NULL AND status != 'stopped'`
    )
    .all()
    .map((r) => r.port);

  for (let p = 4000; p < 5000; p++) {
    if (!used.includes(p)) return p;
  }
  throw new Error("No free ports available in range 4000-5000");
}

/**
 * Stable cache key for a source — same repo always reuses the same cache.
 * For git URLs: hash the URL. For uploads: use the deployment ID (no reuse).
 */
function cacheKeyForSource(source: string): string {
  if (source === "upload") return `upload-${Date.now()}`;
  // Normalize: strip .git, lowercase
  return source.replace(/\.git$/, "").toLowerCase()
    .replace(/[^a-z0-9]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 60);
}

// ── Caddy ────────────────────────────────────────────────────────────────────

async function updateCaddyRoute(deploymentId: string, port: number) {
  const routeId = `deploy-${deploymentId}`;
  const route = {
    "@id": routeId,
    match: [{ path: [`/deploy/${deploymentId}/*`, `/deploy/${deploymentId}`] }],
    handle: [
      {
        handler: "reverse_proxy",
        upstreams: [{ dial: `host.docker.internal:${port}` }],
        headers: {
          request: { set: { "X-Forwarded-Prefix": [`/deploy/${deploymentId}`] } },
        },
      },
    ],
  };

  // Try PATCH first (update existing route), fall back to POST (new route)
  const patchRes = await fetch(
    `${CADDY_ADMIN}/id/${routeId}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(route),
    }
  );

  if (!patchRes.ok) {
    const postRes = await fetch(
      `${CADDY_ADMIN}/config/apps/http/servers/srv0/routes`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(route),
      }
    );
    if (!postRes.ok) {
      const body = await postRes.text();
      throw new Error(`Caddy admin API error: ${postRes.status} ${body}`);
    }
  }
}

// ── Health check ─────────────────────────────────────────────────────────────

/**
 * Poll http://localhost:<port>/ until it responds 2xx or we give up.
 * Used to verify the new container is ready before cutting traffic over.
 */
async function waitForHealthy(
  deploymentId: string,
  port: number
): Promise<boolean> {
  log(deploymentId, `Health checking container on port ${port}...`, "system");
  for (let i = 0; i < HEALTH_CHECK_RETRIES; i++) {
    try {
      const res = await fetch(`http://host.docker.internal:${port}/`, {
        signal: AbortSignal.timeout(2000),
      });
      if (res.status < 500) {
        log(deploymentId, `Container healthy (HTTP ${res.status})`, "system");
        return true;
      }
    } catch {
      // not ready yet
    }
    log(deploymentId, `Waiting for container... (${i + 1}/${HEALTH_CHECK_RETRIES})`, "system");
    await sleep(HEALTH_CHECK_INTERVAL_MS);
  }
  log(deploymentId, "Health check timed out — proceeding anyway", "stderr");
  return false;
}

// ── Graceful stop ─────────────────────────────────────────────────────────────

/**
 * Stop a container gracefully:
 * 1. Send SIGTERM via `docker stop --time N` (allows graceful shutdown)
 * 2. Remove the container
 */
async function gracefulStop(
  deploymentId: string,
  containerId: string
): Promise<void> {
  log(deploymentId, `Gracefully stopping old container ${containerId.slice(0, 12)}...`, "system");
  try {
    await captureCommand("docker", [
      "stop",
      `--time=${GRACEFUL_STOP_TIMEOUT_S}`,
      containerId,
    ]);
    await captureCommand("docker", ["rm", containerId]);
    log(deploymentId, "Old container stopped and removed", "system");
  } catch (err) {
    log(deploymentId, `Warning: could not stop old container: ${err}`, "stderr");
  }
}

// ── Build (with cache) ────────────────────────────────────────────────────────

async function buildImage(
  deploymentId: string,
  deployDir: string,
  imageTag: string,
  cacheKey: string
): Promise<void> {
  const cacheDir = path.join(CACHE_DIR, cacheKey);
  fs.mkdirSync(cacheDir, { recursive: true });

  const buildkitName = `buildkit-${cacheKey.slice(0, 12)}`;

  // Start BuildKit container if not already running (shared per cache key
  // so builds of the same repo share one BuildKit daemon)
  try {
    await captureCommand("docker", ["inspect", buildkitName]);
    log(deploymentId, `Reusing BuildKit daemon: ${buildkitName}`, "system");
  } catch {
    log(deploymentId, `Starting BuildKit daemon: ${buildkitName}`, "system");
    await captureCommand("docker", [
      "run", "--rm", "--privileged", "-d",
      "--name", buildkitName,
      "moby/buildkit",
    ]);
    // Give BuildKit a moment to initialize
    await sleep(1000);
  }

  process.env.BUILDKIT_HOST = `docker-container://${buildkitName}`;

  log(deploymentId, `Building with cache key: ${cacheKey}`, "system");

  await runCommand(
    deploymentId,
    "railpack",
    [
      "build",
      "--name", imageTag,
      ".",
    ],
    deployDir,
    { BUILDKIT_HOST: `docker-container://${buildkitName}` }
  );
}

// ── Run container ─────────────────────────────────────────────────────────────

async function startContainer(
  deploymentId: string,
  imageTag: string,
  port: number
): Promise<string> {
  const containerName = `brimble-${deploymentId.slice(0, 8)}`;

  await runCommand(
    deploymentId,
    "docker",
    [
      "run", "-d",
      "--name", containerName,
      "-p", `${port}:3000`,
      // No --restart here — we manage lifecycle ourselves for zero-downtime
      "--stop-timeout", String(GRACEFUL_STOP_TIMEOUT_S),
      imageTag,
    ],
    WORK_DIR
  );

  const containerId = await captureCommand("docker", [
    "ps", "-q", "--filter", `name=${containerName}`,
  ]);

  return containerId;
}

// ── Main pipeline ─────────────────────────────────────────────────────────────

export async function runPipeline(
  deploymentId: string,
  source: string,
  uploadedPath?: string
) {
  const deployDir = path.join(WORK_DIR, deploymentId);

  try {
    // ── 1. Clone / copy source ──────────────────────────────────────────────
    setStatus(deploymentId, "cloning");
    log(deploymentId, "Starting source acquisition...", "system");

    if (source === "upload" && uploadedPath) {
      fs.mkdirSync(deployDir, { recursive: true });
      log(deploymentId, `Extracting uploaded archive...`, "system");
      await runCommand(deploymentId, "tar", ["-xzf", uploadedPath, "-C", deployDir], WORK_DIR);
    } else {
      fs.mkdirSync(deployDir, { recursive: true });
      log(deploymentId, `Cloning ${source}`, "system");
      const git = simpleGit();
      await git.clone(source, deployDir, ["--depth", "1"]);
      log(deploymentId, "Clone complete", "system");
    }

    // ── 2. Build with Railpack + cache ──────────────────────────────────────
    setStatus(deploymentId, "building");
    log(deploymentId, "Building image with Railpack...", "system");

    const cacheKey = cacheKeyForSource(source);
    const imageTag = `brimble-${deploymentId.slice(0, 8)}:latest`;

    await buildImage(deploymentId, deployDir, imageTag, cacheKey);
    log(deploymentId, `Image built: ${imageTag}`, "system");

    // Record in image history for future rollbacks
    queries.insertImageHistory.run(source, imageTag);

    // ── 3. Zero-downtime deploy ─────────────────────────────────────────────
    setStatus(deploymentId, "deploying");

    // Check if there's an existing running deployment for this source
    const existingDeployment = db
      .prepare<[string, string], { id: string; container_id: string; port: number }>(
        `SELECT id, container_id, port FROM deployments
         WHERE source = ? AND status = 'running' AND id != ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(source, deploymentId);

    const port = allocatePort();
    log(deploymentId, `Starting new container on port ${port}...`, "system");

    const containerId = await startContainer(deploymentId, imageTag, port);
    log(deploymentId, `New container started: ${containerId.slice(0, 12)}`, "system");

    // Health check the new container before cutting traffic
    await waitForHealthy(deploymentId, port);

    // ── 4. Update Caddy to point at new container ───────────────────────────
    log(deploymentId, "Updating Caddy route...", "system");
    try {
      await updateCaddyRoute(deploymentId, port);
      log(deploymentId, "Caddy route updated — traffic now flowing to new container", "system");
    } catch (err) {
      log(deploymentId, `Warning: Caddy update failed: ${err}`, "stderr");
    }

    // ── 5. Gracefully stop old container AFTER traffic is cut ───────────────
    if (existingDeployment?.container_id) {
      // Brief drain window — let in-flight requests finish
      await sleep(2000);
      await gracefulStop(deploymentId, existingDeployment.container_id);
    }

    const deployUrl = `/deploy/${deploymentId}`;
    setStatus(deploymentId, "running", {
      image_tag: imageTag,
      port,
      container_id: containerId,
      url: deployUrl,
      cache_key: cacheKey,
    });

    log(deploymentId, `Deployment live at ${deployUrl}`, "system");
    logBus.publishDone(deploymentId);

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(deploymentId, `Pipeline failed: ${message}`, "stderr");
    setStatus(deploymentId, "failed");
    logBus.publishDone(deploymentId);
  }
}

// ── Rollback pipeline ─────────────────────────────────────────────────────────

/**
 * Skip the build entirely — run a previously built image tag directly.
 * Still does zero-downtime swap via health check + Caddy update.
 */
export async function runRollback(
  deploymentId: string,
  source: string,
  imageTag: string
) {
  try {
    setStatus(deploymentId, "deploying");
    log(deploymentId, `Rolling back to image: ${imageTag}`, "system");

    // Verify the image actually exists locally
    try {
      await captureCommand("docker", ["image", "inspect", imageTag]);
      log(deploymentId, "Image found locally", "system");
    } catch {
      throw new Error(`Image ${imageTag} not found locally — it may have been pruned`);
    }

    const existingDeployment = db
      .prepare<[string, string], { id: string; container_id: string; port: number }>(
        `SELECT id, container_id, port FROM deployments
         WHERE source = ? AND status = 'running' AND id != ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(source, deploymentId);

    const port = allocatePort();
    log(deploymentId, `Starting rollback container on port ${port}...`, "system");

    const containerId = await startContainer(deploymentId, imageTag, port);
    log(deploymentId, `Rollback container started: ${containerId.slice(0, 12)}`, "system");

    await waitForHealthy(deploymentId, port);

    log(deploymentId, "Updating Caddy route...", "system");
    try {
      await updateCaddyRoute(deploymentId, port);
      log(deploymentId, "Traffic switched to rollback container", "system");
    } catch (err) {
      log(deploymentId, `Warning: Caddy update failed: ${err}`, "stderr");
    }

    if (existingDeployment?.container_id) {
      await sleep(2000);
      await gracefulStop(deploymentId, existingDeployment.container_id);
    }

    const deployUrl = `/deploy/${deploymentId}`;
    setStatus(deploymentId, "running", {
      image_tag: imageTag,
      port,
      container_id: containerId,
      url: deployUrl,
    });

    log(deploymentId, `Rollback complete — live at ${deployUrl}`, "system");
    logBus.publishDone(deploymentId);

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log(deploymentId, `Rollback failed: ${message}`, "stderr");
    setStatus(deploymentId, "failed");
    logBus.publishDone(deploymentId);
  }
}
