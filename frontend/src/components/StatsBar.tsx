import { useDeployments } from "../api/queries.ts";

export function StatsBar() {
  const { data: deployments } = useDeployments();

  const total = deployments?.length ?? 0;
  const running = deployments?.filter((d) => d.status === "running").length ?? 0;
  const inProgress = deployments?.filter((d) =>
    ["pending", "cloning", "building", "deploying"].includes(d.status)
  ).length ?? 0;
  const failed = deployments?.filter((d) => d.status === "failed").length ?? 0;

  const stats = [
    { label: "Total", value: total, color: "var(--text)" },
    { label: "Running", value: running, color: "#10b981" },
    { label: "In Progress", value: inProgress, color: "#f59e0b" },
    { label: "Failed", value: failed, color: "#ef4444" },
  ];

  return (
    <div className="stats-bar">
      {stats.map((stat) => (
        <div key={stat.label} className="stat-card">
          <span className="stat-value" style={{ color: stat.color }}>
            {stat.value}
          </span>
          <span className="stat-label">{stat.label}</span>
        </div>
      ))}
    </div>
  );
}