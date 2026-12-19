// Client-side hand-off between the landing page and /fix/[id] (sessionStorage).
import type { AnalyzeResult, FixState, TraceEvent } from "../types";

export interface RunInput {
  image?: string; // data URL, already resized
  text?: string;
  example?: string;
}

export interface RunSnapshot {
  input: RunInput;
  trace?: TraceEvent[];
  result?: AnalyzeResult;
  fix?: FixState | null;
}

const key = (id: string) => `fixlens:run:${id}`;

export function newRunId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function saveRun(id: string, snapshot: RunSnapshot): void {
  try {
    sessionStorage.setItem(key(id), JSON.stringify(snapshot));
  } catch {
    // Storage full (large photo): keep going without persistence.
  }
}

export function loadRun(id: string): RunSnapshot | null {
  const raw = sessionStorage.getItem(key(id));
  return raw ? (JSON.parse(raw) as RunSnapshot) : null;
}
