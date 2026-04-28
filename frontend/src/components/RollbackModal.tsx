import { useImageHistory, useRollbackDeployment } from "../api/queries";
import { toast } from "./Toast";
import type { Deployment } from "../api/client";

interface Props {
  deployment: Deployment;
  onClose: () => void;
}

export function RollbackModal({ deployment, onClose }: Props) {
  const { data: history, isLoading } = useImageHistory(deployment.id);
  const rollbackMutation = useRollbackDeployment();

  function handleRollback(imageTag: string) {
    rollbackMutation.mutate(
      { id: deployment.id, imageTag },
      {
        onSuccess: () => {
          toast(`Rolling back to ${imageTag}`, "info");
          onClose();
        },
        onError: (err) => toast(err.message, "error"),
      }
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal rollback-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rollback-header">
          <span className="rollback-title">Rollback — {deployment.name}</span>
          <button className="drawer-close" onClick={onClose}>✕</button>
        </div>

        <p className="rollback-sub">
          Select a previously built image to deploy without rebuilding.
        </p>

        {isLoading && <p className="rollback-loading">Loading history…</p>}

        {!isLoading && (!history || history.length === 0) && (
          <p className="rollback-empty">No previous builds found for this source.</p>
        )}

        {history && history.length > 0 && (
          <div className="rollback-list">
            {history.map((entry) => {
              const isCurrent = entry.image_tag === deployment.image_tag;
              return (
                <div key={entry.id} className={`rollback-entry ${isCurrent ? "current" : ""}`}>
                  <div className="rollback-entry-info">
                    <code className="rollback-tag">{entry.image_tag}</code>
                    <span className="rollback-date">
                      {new Date(entry.built_at).toLocaleString()}
                    </span>
                    {isCurrent && <span className="rollback-badge">current</span>}
                  </div>
                  <button
                    className="btn-rollback-action"
                    disabled={isCurrent || rollbackMutation.isPending}
                    onClick={() => handleRollback(entry.image_tag)}
                  >
                    {isCurrent ? "Active" : "Deploy this"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
