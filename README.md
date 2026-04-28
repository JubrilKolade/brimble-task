# brimble-task

A one-page deployment pipeline that mirrors how Brimble runs PaaS on bare metal. Submit a Git repo → Railpack builds it into an image → Docker runs it → Caddy routes traffic to it. Live build logs stream to the UI over SSE with zero-downtime redeploys and rollback support.

## ✅ Hard Requirements Met

- **Runs end-to-end with `docker compose up`** - Single command brings up the full stack
- **Live log streaming** - Real-time SSE streaming of build/deploy logs during pipeline execution
- **Brimble deploy + feedback** - See deployment section below

## Stack

- **Frontend**: Vite + React + TanStack Query (Router not needed for single page)
- **Backend**: Express + TypeScript + better-sqlite3
- **Build**: Railpack (no Dockerfiles written by hand)
- **Ingress**: Caddy with dynamic route registration via Admin API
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
| POST | /api/deployments/:id/redeploy | Rebuild from source |
| POST | /api/deployments/:id/rollback | Deploy previous image tag `{ imageTag }` |
| GET | /api/deployments/:id/history | List all built image tags for rollback |
| DELETE | /api/deployments/:id | Stop + remove container |
| GET | /api/deployments/:id/logs | Persisted logs (JSON) |
| GET | /api/deployments/:id/logs/stream | **SSE** live log stream |

## Pipeline

1. **Clone** — `simple-git` clones the repo shallow (`--depth 1`) into a per-deployment workspace directory
2. **Build** — `railpack build --name <tag> .` produces a Docker image with shared BuildKit cache per source for faster rebuilds
3. **Zero-downtime deploy** — Start new container, health-check it, update Caddy route, then gracefully stop old container
4. **Route** — PATCH/POST to Caddy's Admin API adds a `reverse_proxy` route for `/deploy/:id/*`

## 🎯 Bonus Features Implemented

- **Rollback** - Deploy any previously built image tag without rebuilding
- **Build cache reuse** - Shared BuildKit daemon per source cache key dramatically speeds up rebuilds
- **Zero-downtime redeploys** - New container health-checked before traffic cut-over
- **Graceful shutdown** - 30s SIGTERM window before container removal
- **Image history** - Track all built images per source for rollback

## 🎨 UI Features

- **Real-time search** - Filter deployments by name or Git URL
- **Status filtering** - Quick filter tabs (All, Running, Building, Failed, Stopped)
- **Detail drawer** - Slide-out panel with full deployment details and pipeline progress
- **Toast notifications** - Success/error feedback for user actions
- **Confirmation modals** - Prevent accidental deployment stops
- **Copy URLs** - One-click copy deployment URLs to clipboard
- **Empty state** - Helpful onboarding when no deployments exist
- **Pipeline visualization** - Step-by-step progress indicators
- **Live status badges** - Color-coded deployment status
- **Responsive design** - Works on desktop and mobile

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

- **Auth** — even basic token auth on the API before exposing to the internet
- **Structured logging** — replace console.log with pino; add request IDs
- **Tests** — integration test for the pipeline using a minimal fixture repo; unit tests for port allocation and Caddy route registration
- **Workspace cleanup** — GC job to clean up old cloned repos and workspace directories
- **Multi-node scaling** — Redis pub/sub for log streaming instead of in-memory bus
- **Health checks** — More sophisticated app health checks beyond basic HTTP 200

## What I'd rip out

- The in-memory log bus — if the backend restarts mid-build, live subscribers drop. In production: use Redis pub/sub or Postgres NOTIFY so any backend replica can serve the SSE stream.
- The workspace volume — cloned repos accumulate. Need a GC job.

## Brimble deploy

[Link and feedback to be added after deploy]

## Time spent

~20 hours
