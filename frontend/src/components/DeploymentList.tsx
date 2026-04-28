import { useState } from "react";
import { useDeployments, useDeleteDeployment } from "../api/queries.ts";
import { LogStream } from "./LogStream.tsx";
import type { Deployment } from "../api/client.ts";

const STATUS_COLORS: Record<string, string> = {
  pending: "#6b7280",
  cloning: "#f59e0b",
  building: "#3b82f6",
  deploying: "#8b5cf6",
  running: "#10b981",
  failed: "#ef4444",
  stopped: "#6b7280",
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className="status-badge"
      style={{ "--status-color": STATUS_COLORS[status] ?? "#6b7280" } as React.CSSProperties}
    >
      {status}
    </span>
  );
}

function DeploymentRow({ deployment }: { deployment: Deployment }) {
  const [expanded, setExpanded] = useState(false);
  const deleteMutation = useDeleteDeployment();

  const isActive = ["pending", "cloning", "building", "deploying"].includes(
    deployment.status
  );

  // Auto-expand logs when active
  const showLogs = expanded || isActive;

  return (
    <div className={`deployment-row ${isActive ? "active" : ""}`}>
      <div className="deployment-header">
        <div className="deployment-info">
          <span className="deployment-name">{deployment.name}</span>
          <StatusBadge status={deployment.status} />
          {deployment.image_tag && (
            <code className="image-tag">{deployment.image_tag}</code>
          )}
        </div>

        <div className="deployment-actions">
          {deployment.url && deployment.status === "running" && (
            <a
              href={deployment.url}
              target="_blank"
              rel="noreferrer"
              className="btn-link"
            >
              Open ↗
            </a>
          )}

          <button
            className="btn-toggle"
            onClick={() => setExpanded((v) => !v)}
          >
            {showLogs ? "Hide logs" : "Logs"}
          </button>

          {deployment.status !== "stopped" && (
            <button
              className="btn-delete"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(deployment.id)}
            >
              Stop
            </button>
          )}
        </div>
      </div>

      <div className="deployment-meta">
        <span className="deployment-source">{deployment.source}</span>
        <span className="deployment-time">
          {new Date(deployment.created_at).toLocaleString()}
        </span>
      </div>

      {showLogs && (
        <LogStream deploymentId={deployment.id} status={deployment.status} />
      )}
    </div>
  );
}

export function DeploymentList() {
  const { data: deployments, isLoading, error } = useDeployments();

  if (isLoading) return <div className="loading">Loading deployments…</div>;
  if (error) return <div className="error">Error: {error.message}</div>;
  if (!deployments?.length)
    return <div className="empty">No deployments yet. Create one above.</div>;

  return (
    <div className="deployment-list">
      {deployments.map((d) => (
        <DeploymentRow key={d.id} deployment={d} />
      ))}
    </div>
  );
}
