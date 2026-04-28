const BASE = "/api";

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
  stream: "stdout" | "stderr" | "system";
  ts: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API ${res.status}: ${body}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getDeployments: () => request<Deployment[]>("/deployments"),
  getDeployment: (id: string) => request<Deployment>(`/deployments/${id}`),

  createDeployment: (gitUrl: string, name?: string) =>
    request<Deployment>("/deployments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gitUrl, name }),
    }),

  uploadDeployment: (file: File, name?: string) => {
    const form = new FormData();
    form.append("archive", file);
    if (name) form.append("name", name);
    return request<Deployment>("/deployments/upload", {
      method: "POST",
      body: form,
    });
  },

  deleteDeployment: (id: string) =>
    request<{ success: boolean }>(`/deployments/${id}`, { method: "DELETE" }),

  redeployDeployment: (id: string) =>
    request<Deployment>(`/deployments/${id}/redeploy`, { method: "POST" }),

  getImageHistory: (id: string) =>
    request<{ id: number; source: string; image_tag: string; built_at: string }[]>(
      `/deployments/${id}/history`
    ),

  rollbackDeployment: (id: string, imageTag: string) =>
    request<Deployment>(`/deployments/${id}/rollback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageTag }),
    }),

  getLogs: (id: string) => request<LogEntry[]>(`/deployments/${id}/logs`),

  /** Returns an EventSource connected to the SSE log stream */
  streamLogs: (id: string) =>
    new EventSource(`${BASE}/deployments/${id}/logs/stream`),
};
