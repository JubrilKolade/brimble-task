import { EventEmitter } from "events";

export interface LogLine {
  line: string;
  stream: "stdout" | "stderr" | "system";
  ts: string;
}

/**
 * Simple pub/sub bus for streaming logs to SSE clients.
 * Each deployment gets its own channel keyed by deployment ID.
 */
class LogBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(100); // many SSE clients can subscribe
  }

  publish(deploymentId: string, entry: LogLine) {
    this.emit(`log:${deploymentId}`, entry);
  }

  publishDone(deploymentId: string) {
    this.emit(`done:${deploymentId}`);
  }

  subscribe(deploymentId: string, cb: (entry: LogLine) => void) {
    this.on(`log:${deploymentId}`, cb);
    return () => this.off(`log:${deploymentId}`, cb);
  }

  onDone(deploymentId: string, cb: () => void) {
    this.once(`done:${deploymentId}`, cb);
    return () => this.off(`done:${deploymentId}`, cb);
  }
}

export const logBus = new LogBus();
