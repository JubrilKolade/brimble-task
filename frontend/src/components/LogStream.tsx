import { useEffect, useRef, useState } from "react";
import { api } from "../api/client.js";
import type { DeploymentStatus } from "../api/client.js";

interface Props {
  deploymentId: string;
  status: DeploymentStatus;
}

interface StreamLine {
  line: string;
  stream: string;
  ts: string;
}

export function LogStream({ deploymentId, status }: Props) {
  const [lines, setLines] = useState<StreamLine[]>([]);
  const [connected, setConnected] = useState(false);
  const [done, setDone] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    // Close any existing connection
    esRef.current?.close();

    setLines([]);
    setDone(false);
    setConnected(false);

    const es = api.streamLogs(deploymentId);
    esRef.current = es;

    es.onopen = () => setConnected(true);

    es.onmessage = (event) => {
      const data = JSON.parse(event.data) as StreamLine & { type?: string };
      if (data.type === "done") {
        setDone(true);
        es.close();
        return;
      }
      setLines((prev) => [...prev, data]);
    };

    es.onerror = () => {
      setConnected(false);
      // SSE auto-reconnects — only close if we're in a terminal state
      if (["running", "failed", "stopped"].includes(status)) {
        es.close();
        setDone(true);
      }
    };

    return () => {
      es.close();
    };
  }, [deploymentId]);

  // Auto-scroll to bottom
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [lines]);

  return (
    <div className="log-stream">
      <div className="log-header">
        <span className="log-title">Logs</span>
        <span className={`log-status ${done ? "done" : connected ? "live" : "connecting"}`}>
          {done ? "● done" : connected ? "● live" : "○ connecting…"}
        </span>
      </div>

      <div className="log-body">
        {lines.length === 0 && !done && (
          <span className="log-empty">Waiting for output…</span>
        )}
        {lines.map((entry, i) => (
          <div
            key={i}
            className={`log-line log-${entry.stream}`}
          >
            <span className="log-ts">
              {new Date(entry.ts).toLocaleTimeString()}
            </span>
            <span className="log-text">{entry.line}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
