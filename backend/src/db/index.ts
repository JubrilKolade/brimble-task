import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "../../data/deployments.db");

// Ensure data directory exists
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent read performance
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS deployments (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    source      TEXT NOT NULL,        -- git URL or "upload"
    status      TEXT NOT NULL DEFAULT 'pending',
    image_tag   TEXT,
    port        INTEGER,
    container_id TEXT,
    url         TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS logs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    deployment_id TEXT NOT NULL,
    line          TEXT NOT NULL,
    stream        TEXT NOT NULL DEFAULT 'stdout',  -- stdout | stderr | system
    ts            TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (deployment_id) REFERENCES deployments(id)
  );

  CREATE INDEX IF NOT EXISTS idx_logs_deployment_id ON logs(deployment_id);
`);

export type DeploymentStatus =
  | "pending"
  | "cloning"
  | "building"
  | "deploying"
  | "running"
  | "failed"
  | "stopped";

export interface Deployment {
  id: string;
  name: string;
  source: string;
  status: DeploymentStatus;
  image_tag: string | null;
  port: number | null;
  container_id: string | null;
  url: string | null;
  created_at: string;
  updated_at: string;
}

export interface LogEntry {
  id: number;
  deployment_id: string;
  line: string;
  stream: string;
  ts: string;
}

// ── Prepared statements ──────────────────────────────────────────────────────

export const queries = {
  getAllDeployments: db.prepare<[], Deployment>(
    `SELECT * FROM deployments ORDER BY created_at DESC`
  ),

  getDeploymentById: db.prepare<[string], Deployment>(
    `SELECT * FROM deployments WHERE id = ?`
  ),

  insertDeployment: db.prepare<
    [string, string, string],
    Deployment
  >(
    `INSERT INTO deployments (id, name, source) VALUES (?, ?, ?) RETURNING *`
  ),

  updateDeploymentStatus: db.prepare<[string, string], void>(
    `UPDATE deployments SET status = ?, updated_at = datetime('now') WHERE id = ?`
  ),

  updateDeploymentFull: db.prepare<
    [string, string | null, number | null, string | null, string | null, string],
    void
  >(
    `UPDATE deployments
     SET status = ?, image_tag = ?, port = ?, container_id = ?, url = ?, updated_at = datetime('now')
     WHERE id = ?`
  ),

  insertLog: db.prepare<[string, string, string], void>(
    `INSERT INTO logs (deployment_id, line, stream) VALUES (?, ?, ?)`
  ),

  getLogsByDeploymentId: db.prepare<[string], LogEntry>(
    `SELECT * FROM logs WHERE deployment_id = ? ORDER BY id ASC`
  ),
};
