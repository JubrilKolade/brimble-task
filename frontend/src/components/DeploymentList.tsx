import { useState } from "react";
import { useDeployments, useDeleteDeployment, useRedeployDeployment } from "../api/queries";
import { LogStream } from "./LogStream";
import { DetailDrawer } from "./DetailDrawer";
import { ConfirmModal } from "./ConfirmModal";
import { EmptyState } from "./EmptyState";
import { toast } from "./Toast";
import { RollbackModal } from "./RollbackModal";
import type { Deployment, DeploymentStatus } from "../api/client";

const STATUS_COLORS: Record<string, string> = {
  pending: "#6b7280",
  cloning: "#f59e0b",
  building: "#3b82f6",
  deploying: "#8b5cf6",
  running: "#10b981",
  failed: "#ef4444",
  stopped: "#6b7280",
};

type FilterStatus = "all" | DeploymentStatus;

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

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button className="btn-copy" onClick={copy} title="Copy URL">
      {copied ? "✓" : "⎘"}
    </button>
  );
}

function DeploymentRow({ deployment }: { deployment: Deployment }) {
  const [expanded, setExpanded] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [showRollback, setShowRollback] = useState(false);

  const deleteMutation = useDeleteDeployment();
  const redeployMutation = useRedeployDeployment();

  const isActive = ["pending", "cloning", "building", "deploying"].includes(deployment.status);
  const showLogs = expanded || isActive;

  function handleStop() {
    deleteMutation.mutate(deployment.id, {
      onSuccess: () => toast("Deployment stopped", "info"),
      onError: () => toast("Failed to stop deployment", "error"),
    });
    setConfirmStop(false);
  }

  function handleRedeploy() {
    redeployMutation.mutate(deployment.id, {
      onSuccess: () => toast(`Redeploying ${deployment.name}...`, "info"),
      onError: () => toast("Failed to redeploy", "error"),
    });
  }

  return (
    <>
      <div className={`deployment-row ${isActive ? "active" : ""}`}>
        <div className="deployment-header">
          <div className="deployment-info">
            <button
              className="deployment-name-btn"
              onClick={() => setShowDrawer(true)}
              title="View details"
            >
              {deployment.name}
            </button>
            <StatusBadge status={deployment.status} />
            {deployment.image_tag && (
              <code className="image-tag">{deployment.image_tag}</code>
            )}
          </div>

          <div className="deployment-actions">
            {deployment.url && deployment.status === "running" && (
              <>
                <a href={deployment.url} target="_blank" rel="noreferrer" className="btn-link">
                  Open ↗
                </a>
                <CopyButton text={window.location.origin + deployment.url} />
              </>
            )}

            <button className="btn-toggle" onClick={() => setExpanded((v) => !v)}>
              {showLogs ? "Hide logs" : "Logs"}
            </button>

            {["running", "failed", "stopped"].includes(deployment.status) && (
              <button
                className="btn-redeploy"
                disabled={redeployMutation.isPending}
                onClick={handleRedeploy}
                title="Redeploy"
              >
                ↺ Redeploy
              </button>
            )}

            {deployment.image_tag && (
              <button
                className="btn-rollback"
                onClick={() => setShowRollback(true)}
                title="Rollback to previous version"
              >
                ⏮ Rollback
              </button>
            )}

            {deployment.status !== "stopped" && (
              <button
                className="btn-delete"
                disabled={deleteMutation.isPending}
                onClick={() => setConfirmStop(true)}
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

      {showDrawer && (
        <DetailDrawer deployment={deployment} onClose={() => setShowDrawer(false)} />
      )}

      {confirmStop && (
        <ConfirmModal
          message={`Stop "${deployment.name}"? The container will be removed.`}
          onConfirm={handleStop}
          onCancel={() => setConfirmStop(false)}
        />
      )}

      {showRollback && (
        <RollbackModal
          deployment={deployment}
          onClose={() => setShowRollback(false)}
        />
      )}
    </>
  );
}

export function DeploymentList() {
  const { data: deployments, isLoading, error } = useDeployments();
  const [filter, setFilter] = useState<FilterStatus>("all");
  const [search, setSearch] = useState("");

  if (isLoading) return <div className="loading">Loading deployments...</div>;
  if (error) return <div className="error">Error: {error.message}</div>;
  if (!deployments?.length) return <EmptyState />;

  const filtered = deployments.filter((d) => {
    const matchesFilter = filter === "all" || d.status === filter;
    const matchesSearch =
      d.name.toLowerCase().includes(search.toLowerCase()) ||
      d.source.toLowerCase().includes(search.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  const filterOptions: { label: string; value: FilterStatus }[] = [
    { label: "All", value: "all" },
    { label: "Running", value: "running" },
    { label: "Building", value: "building" },
    { label: "Failed", value: "failed" },
    { label: "Stopped", value: "stopped" },
  ];

  return (
    <div>
      <div className="list-controls">
        <input
          type="text"
          className="search-input"
          placeholder="Search by name or source..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="filter-tabs">
          {filterOptions.map((opt) => (
            <button
              key={opt.value}
              className={`filter-tab ${filter === opt.value ? "active" : ""}`}
              onClick={() => setFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="loading">No deployments match your filter.</div>
      ) : (
        <div className="deployment-list">
          {filtered.map((d) => (
            <DeploymentRow key={d.id} deployment={d} />
          ))}
        </div>
      )}
    </div>
  );
}
