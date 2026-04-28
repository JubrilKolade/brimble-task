import type { Deployment } from "../api/client";

interface Props {
  deployment: Deployment;
  onClose: () => void;
}

const STATUS_COLORS: Record<string, string> = {
  pending: "#6b7280",
  cloning: "#f59e0b",
  building: "#3b82f6",
  deploying: "#8b5cf6",
  running: "#10b981",
  failed: "#ef4444",
  stopped: "#6b7280",
};

function duration(start: string, end: string) {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}

export function DetailDrawer({ deployment, onClose }: Props) {
  const rows: [string, string | null | undefined][] = [
    ["ID", deployment.id],
    ["Name", deployment.name],
    ["Source", deployment.source],
    ["Status", deployment.status],
    ["Image tag", deployment.image_tag],
    ["Port", deployment.port?.toString()],
    ["Container ID", deployment.container_id?.slice(0, 12)],
    ["URL", deployment.url],
    ["Created", new Date(deployment.created_at).toLocaleString()],
    ["Updated", new Date(deployment.updated_at).toLocaleString()],
    ["Duration", duration(deployment.created_at, deployment.updated_at)],
  ];

  return (
    <div className="drawer-overlay" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <span className="drawer-title">{deployment.name}</span>
          <button className="drawer-close" onClick={onClose}>✕</button>
        </div>

        {/* Pipeline progress */}
        <div className="pipeline-track">
          {["cloning", "building", "deploying", "running"].map((stage) => {
            const stages = ["cloning", "building", "deploying", "running", "failed", "stopped"];
            const currentIdx = stages.indexOf(deployment.status);
            const stageIdx = stages.indexOf(stage);
            const isActive = deployment.status === stage;
            const isDone = currentIdx > stageIdx && deployment.status !== "failed";
            return (
              <div
                key={stage}
                className={`pipeline-step ${isActive ? "active" : ""} ${isDone ? "done" : ""}`}
                style={{ "--step-color": STATUS_COLORS[stage] } as React.CSSProperties}
              >
                <div className="pipeline-dot" />
                <span className="pipeline-label">{stage}</span>
              </div>
            );
          })}
        </div>

        <div className="drawer-body">
          {rows.map(([label, value]) => (
            value ? (
              <div key={label} className="drawer-row">
                <span className="drawer-key">{label}</span>
                <span className="drawer-val">{value}</span>
              </div>
            ) : null
          ))}
        </div>
      </div>
    </div>
  );
}
