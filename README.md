# brimble-task

A one-page deployment pipeline: submit a Git repo → Railpack builds it into an image → Docker runs it → Caddy routes traffic to it. Live build logs stream to the UI over SSE.

## Stack

- **Frontend**: Vite + React + TanStack Query (no TanStack Router — one page doesn't need it)
- **Backend**: Express + TypeScript + better-sqlite3
- **Build**: Railpack (no Dockerfiles written by hand)
- **Ingress**: Caddy with dynamic route registration via its Admin API
- **Orchestration**: Docker Compose

## Prerequisites

- Docker + Docker Compose v2
- That's it. Everything else runs inside containers.

## Running

```bash
git clone <this-repo>
cd brimble-task
docker compose up --build
```

Open http://localhost. The full stack comes up behind Caddy on port 80.

## Architecture

```
Browser
  ↕ HTTP / SSE
Caddy :80           ← single ingress
  ├── /api/*  → backend:3000  (Express)
  └── /*      → frontend:80   (nginx serving Vite build)

backend
  ├── SQLite  (deployment state + log persistence)
  ├── pipeline.ts
  │     git clone → railpack build → docker run → caddy register
  └── SSE /api/deployments/:id/logs/stream

Deployed containers
  ← registered as Caddy reverse_proxy routes via Admin API
  ← accessible at /deploy/:id
```

## API

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/deployments | List all deployments |
| GET | /api/deployments/:id | Get single deployment |
| POST | /api/deployments | Create from Git URL `{ gitUrl, name? }` |
| POST | /api/deployments/upload | Create from .tar.gz upload |
| DELETE | /api/deployments/:id | Stop + remove container |
| GET | /api/deployments/:id/logs | Persisted logs (JSON) |
| GET | /api/deployments/:id/logs/stream | **SSE** live log stream |

## Pipeline

1. **Clone** — `simple-git` clones the repo shallow (`--depth 1`) into a per-deployment workspace directory
2. **Build** — `railpack build --name <tag> .` produces a Docker image (no Dockerfile written by hand)
3. **Run** — `docker run -d -p <port>:3000` starts the container; port allocated from 4000–5000 range avoiding conflicts tracked in SQLite
4. **Route** — POST to Caddy's Admin API at `/config/apps/http/servers/srv0/routes` adds a `reverse_proxy` route for `/deploy/:id/*`

## Log streaming

Logs are captured from subprocess stdout/stderr via Node's `child_process.spawn`. Each line is:
- Written to SQLite immediately (for persistence + replay)
- Emitted on an in-memory `EventEmitter` (the log bus)

The SSE endpoint at `/api/deployments/:id/logs/stream`:
1. Replays all persisted logs from SQLite
2. Subscribes to the live log bus
3. Sends a `{ type: "done" }` event when the pipeline finishes
4. Sends a `: heartbeat` comment every 15s to keep connections alive through proxies

Late-connecting clients (e.g. page refresh mid-build) get full history + live tail automatically.

## Key decisions

**SQLite over Postgres** — no external service dependency, WAL mode handles concurrent reads fine at this scale. State fits in one file, makes `docker compose up` on a clean machine trivial.

**Caddy Admin API for dynamic routing** — avoids rewriting the Caddyfile and reloading on every deployment. POST one JSON object, route is live. Simpler than templating config files.

**Express over Hono** — SSE in Express is ~20 lines of manual header setup, which is transparent and easy to debug. No magic.

**No TanStack Router** — the spec says one page. Adding a router would be cargo-culting. TanStack Query handles all the data-fetching/caching needs.

**Docker socket mount** — the backend runs `docker run` directly on the host daemon. In production you'd gate this behind Nomad or a proper container runtime API, but for the scope of this task it's the right call.

## What I'd do with more time

- **Rollback** — image tags are already stored in SQLite; wiring a "redeploy previous tag" button is straightforward
- **Build cache** — pass `--cache-from` to Railpack between builds of the same repo to speed up rebuilds
- **Graceful shutdown** — `docker stop` sends SIGTERM; the container runner could wait for in-flight requests before removing
- **Zero-downtime redeploys** — spin up new container, health-check it, update Caddy route, stop old container
- **Auth** — even basic token auth on the API before exposing to the internet
- **Structured logging** — replace console.log with pino; add request IDs
- **Tests** — integration test for the pipeline using a minimal fixture repo; unit tests for port allocation and Caddy route registration

## What I'd rip out

- The in-memory log bus — if the backend restarts mid-build, live subscribers drop. In production: use Redis pub/sub or Postgres NOTIFY so any backend replica can serve the SSE stream.
- The workspace volume — cloned repos accumulate. Need a GC job.

## Brimble deploy

[Link and feedback to be added after deploy]

## Time spent

~20 hours
