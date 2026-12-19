// Run metrics for /admin/metrics. Stored in Upstash (capped list) or in memory.
import "server-only";
import { redis } from "./ratelimit";
import type { TraceEvent } from "./types";

const KEY = "fixlens:runs";
const MAX_RUNS = 500;

export interface RunRecord {
  at: number;
  status: "match" | "refused" | "error";
  confidence: number;
  totalMs: number;
  tokens: number;
  cached: boolean;
  trace: TraceEvent[];
}

// On globalThis so every route bundle in this process shares one store.
const store = globalThis as typeof globalThis & { __fixlensRuns?: RunRecord[] };
const memory: RunRecord[] = (store.__fixlensRuns ??= []);

export async function recordRun(run: RunRecord): Promise<void> {
  if (redis) {
    await redis.lpush(KEY, JSON.stringify(run));
    await redis.ltrim(KEY, 0, MAX_RUNS - 1);
    return;
  }
  memory.unshift(run);
  memory.length = Math.min(memory.length, MAX_RUNS);
}

export async function recentRuns(): Promise<RunRecord[]> {
  if (!redis) return [...memory];
  const raw = await redis.lrange<string | RunRecord>(KEY, 0, MAX_RUNS - 1);
  return raw.map((r) => (typeof r === "string" ? (JSON.parse(r) as RunRecord) : r));
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}
