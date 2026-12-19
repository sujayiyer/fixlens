// Rate limit + result cache. Upstash Redis when configured, in-memory otherwise
// (in-memory is per server instance — fine for local dev, not for production).
import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env, hasUpstash } from "./env";

const LIMIT = 10;
const WINDOW_MS = 60 * 60 * 1000;
const CACHE_TTL_S = 24 * 60 * 60;

const redis = hasUpstash() ? new Redis({ url: env.upstashUrl!, token: env.upstashToken! }) : null;
const upstashLimiter = redis
  ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(LIMIT, "1 h"), prefix: "fixlens:rl" })
  : null;

// On globalThis so every route bundle in this process shares one store.
const store = globalThis as typeof globalThis & {
  __fixlensHits?: Map<string, number[]>;
  __fixlensCache?: Map<string, { value: unknown; expires: number }>;
};
const memoryHits = (store.__fixlensHits ??= new Map<string, number[]>());
const memoryCache = (store.__fixlensCache ??= new Map<string, { value: unknown; expires: number }>());

export interface LimitResult {
  ok: boolean;
  remaining: number;
  retryAfter: number; // seconds
}

export async function checkRateLimit(ip: string): Promise<LimitResult> {
  if (upstashLimiter) {
    const r = await upstashLimiter.limit(ip);
    return { ok: r.success, remaining: r.remaining, retryAfter: Math.ceil((r.reset - Date.now()) / 1000) };
  }
  // In-memory limiting only in production builds, so local testing isn't throttled.
  if (process.env.NODE_ENV !== "production") return { ok: true, remaining: LIMIT, retryAfter: 0 };
  const now = Date.now();
  const hits = (memoryHits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= LIMIT) {
    return { ok: false, remaining: 0, retryAfter: Math.ceil((hits[0] + WINDOW_MS - now) / 1000) };
  }
  hits.push(now);
  memoryHits.set(ip, hits);
  return { ok: true, remaining: LIMIT - hits.length, retryAfter: 0 };
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  if (redis) return (await redis.get<T>(`fixlens:cache:${key}`)) ?? null;
  const hit = memoryCache.get(key);
  if (!hit || hit.expires < Date.now()) return null;
  return hit.value as T;
}

export async function cacheSet(key: string, value: unknown): Promise<void> {
  if (redis) {
    await redis.set(`fixlens:cache:${key}`, value, { ex: CACHE_TTL_S });
    return;
  }
  memoryCache.set(key, { value, expires: Date.now() + CACHE_TTL_S * 1000 });
}

export { redis };
