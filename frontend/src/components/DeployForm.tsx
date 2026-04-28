import { useState, useRef } from "react";
import { useCreateDeployment, useUploadDeployment } from "../api/queries.ts";

export function DeployForm() {
  const [tab, setTab] = useState<"git" | "upload">("git");
  const [gitUrl, setGitUrl] = useState("");
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const createMutation = useCreateDeployment();
  const uploadMutation = useUploadDeployment();

  const isPending = createMutation.isPending || uploadMutation.isPending;
  const error = createMutation.error || uploadMutation.error;

  function handleSubmit() {
    if (tab === "git") {
      if (!gitUrl.trim()) return;
      createMutation.mutate(
        { gitUrl: gitUrl.trim(), name: name.trim() || undefined },
        { onSuccess: () => { setGitUrl(""); setName(""); } }
      );
    } else {
      if (!file) return;
      uploadMutation.mutate(
        { file, name: name.trim() || undefined },
        { onSuccess: () => { setFile(null); setName(""); if (fileRef.current) fileRef.current.value = ""; } }
      );
    }
  }

  return (
    <div className="deploy-form">
      <h2>New Deployment</h2>

      <div className="tabs">
        <button
          className={tab === "git" ? "active" : ""}
          onClick={() => setTab("git")}
        >
          Git URL
        </button>
        <button
          className={tab === "upload" ? "active" : ""}
          onClick={() => setTab("upload")}
        >
          Upload Archive
        </button>
      </div>

      <div className="fields">
        <input
          type="text"
          placeholder="Deployment name (optional)"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        {tab === "git" ? (
          <input
            type="url"
            placeholder="https://github.com/user/repo"
            value={gitUrl}
            onChange={(e) => setGitUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSubmit()}
          />
        ) : (
          <div className="file-input">
            <input
              ref={fileRef}
              type="file"
              accept=".tar.gz,.tgz"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {file && <span className="filename">{file.name}</span>}
          </div>
        )}
      </div>

      <button
        className="deploy-btn"
        onClick={handleSubmit}
        disabled={isPending || (tab === "git" ? !gitUrl.trim() : !file)}
      >
        {isPending ? "Deploying…" : "Deploy"}
      </button>

      {error && (
        <p className="error">{error.message}</p>
      )}
    </div>
  );
}
