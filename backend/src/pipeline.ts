import { spawn } from "child_process";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import simpleGit from "simple-git";
import { db, queries } from "./db/index.js";
import { logBus, type LogLine } from "./logBus.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.WORK_DIR || path.join(__dirname, "../../workspace");
const CADDY_ADMIN = process.env.CADDY_ADMIN_URL || "http://caddy:2019";

fs.mkdirSync(WORK_DIR, { recursive: true });

// ── Helpers ──────────────────────────────────────────────────────────────────

function log(
  deploymentId: string,
  line: string,
  stream: LogLine["stream"] = "system"
) {
  const ts = new Date().toISOString();
  const entry: LogLine = { line, stream, ts };

  // Persist to DB
  queries.insertLog.run(deploymentId, line, stream);

  // Broadcast to any live SSE subscribers
  logBus.publish(deploymentId, entry);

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
  }
) {
  if (extra) {
    queries.updateDeploymentFull.run(
      status,
      extra.image_tag ?? null,
      extra.port ?? null,
      extra.container_id ?? null,
      extra.url ?? null,
      deploymentId
    );
  } else {
    queries.updateDeploymentStatus.run(status, deploymentId);
  }
}

/**
 * Run a shell command and pipe stdout/stderr to the log bus.
 * Resolves on exit code 0, rejects otherwise.
 */
function runCommand(
  deploymentId: string,
  cmd: string,
  args: string[],
  cwd: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    log(deploymentId, `$ ${cmd} ${args.join(" ")}`, "system");

    const proc = spawn(cmd, args, { cwd, shell: false });

    proc.stdout.on("data", (chunk: Buffer) => {
      chunk
        .toString()
        .split("\n")
        .filter(Boolean)
        .forEach((line) => log(deploymentId, line, "stdout"));
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      chunk
        .toString()
        .split("\n")
        .filter(Boolean)
        .forEach((line) => log(deploymentId, line, "stderr"));
    });

    proc.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Command exited with code ${code}`));
      }
    });

    proc.on("error", reject);
  });
}

/**
 * Run a command and capture stdout as a string (for docker inspect etc.)
 */
function captureCommand(
  cmd: string,
  args: string[],
  cwd?: string
): Promise<string> {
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

/**
 * Find a free port in range 4000-5000 by checking what's already used in DB.
 */
function allocatePort(): number {
  const used = db
    .prepare<[], { port: number }>(
      `SELECT port FROM deployments WHERE port IS NOT NULL`
    )
    .all()
    .map((r) => r.port);

  for (let p = 4000; p < 5000; p++) {
    if (!used.includes(p)) return p;
  }
  throw new Error("No free ports available in range 4000-5000");
}

/**
 * Register a reverse-proxy route in Caddy via its admin API.
 * Route: /deploy/<id>/* → http://localhost:<port>
 */
async function registerCaddyRoute(deploymentId: string, port: number) {
  const routeId = `deploy-${deploymentId}`;

  const route = {
    "@id": routeId,
    match: [{ path: [`/deploy/${deploymentId}/*`, `/deploy/${deploymentId}`] }],
    handle: [
      {
        handler: "reverse_proxy",
        upstreams: [{ dial: `host.docker.internal:${port}` }],
        headers: {
          request: {
            set: {
              "X-Forwarded-Prefix": [`/deploy/${deploymentId}`],
            },
          },
        },
      },
    ],
  };

  const res = await fetch(
    `${CADDY_ADMIN}/config/apps/http/servers/srv0/routes`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(route),
    }
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Caddy admin API error: ${res.status} ${body}`);
  }
}

// ── Main pipeline ────────────────────────────────────────────────────────────

export async function runPipeline(
  deploymentId: string,
  source: string,            // git URL or "upload"
  uploadedPath?: string      // only set for file uploads
) {
  const deployDir = path.join(WORK_DIR, deploymentId);

  try {
    // ── 1. Clone / copy source ──────────────────────────────────────────────
    setStatus(deploymentId, "cloning");
    log(deploymentId, "Starting source acquisition...", "system");

    if (source === "upload" && uploadedPath) {
      log(deploymentId, `Extracting uploaded archive to ${deployDir}`, "system");
      fs.mkdirSync(deployDir, { recursive: true });
      await runCommand(deploymentId, "tar", ["-xzf", uploadedPath, "-C", deployDir], WORK_DIR);
    } else {
      log(deploymentId, `Cloning ${source}`, "system");
      fs.mkdirSync(deployDir, { recursive: true });
      const git = simpleGit();
      await git.clone(source, deployDir, ["--depth", "1"]);
      log(deploymentId, "Clone complete", "system");
    }

    // ── 2. Railpack build ───────────────────────────────────────────────────
    setStatus(deploymentId, "building");
    log(deploymentId, "Building image with Railpack...", "system");

    const imageTag = `brimble-${deploymentId.slice(0, 8)}:latest`;

    const buildkitName = `buildkit-${deploymentId.slice(0, 8)}`;

    // Start a per-deployment BuildKit container (Railpack requires it)
    await runCommand(deploymentId, "docker", [
      "run", "--rm", "--privileged", "-d",
      "--name", buildkitName,
      "moby/buildkit"
    ], deployDir).catch(() => {
      log(deploymentId, "BuildKit may already be running, continuing...", "system");
    });

    process.env.BUILDKIT_HOST = `docker-container://${buildkitName}`;

    await runCommand(
      deploymentId,
      "railpack",
      ["build", "--name", imageTag, "."],
      deployDir
    );

    log(deploymentId, `Image built: ${imageTag}`, "system");
    // ── 3. Run container ────────────────────────────────────────────────────
    setStatus(deploymentId, "deploying");
    log(deploymentId, "Starting container...", "system");

    const port = allocatePort();

    await runCommand(
      deploymentId,
      "docker",
      [
        "run",
        "-d",
        "--name", `brimble-${deploymentId.slice(0, 8)}`,
        "-p", `${port}:3000`,
        "--restart", "unless-stopped",
        imageTag,
      ],
      deployDir
    );

    // Grab the container ID
    const containerId = await captureCommand("docker", [
      "ps",
      "-q",
      "--filter",
      `name=brimble-${deploymentId.slice(0, 8)}`,
    ]);

    log(deploymentId, `Container running: ${containerId}`, "system");

    // ── 4. Register Caddy route ─────────────────────────────────────────────
    log(deploymentId, "Registering Caddy route...", "system");

    try {
      await registerCaddyRoute(deploymentId, port);
      log(deploymentId, "Caddy route registered", "system");
    } catch (err) {
      // Non-fatal — deployment still works via direct port
      log(deploymentId, `Warning: Caddy registration failed: ${err}`, "stderr");
    }

    const deployUrl = `/deploy/${deploymentId}`;

    // ── 5. Mark running ─────────────────────────────────────────────────────
    setStatus(deploymentId, "running", {
      image_tag: imageTag,
      port,
      container_id: containerId,
      url: deployUrl,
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
