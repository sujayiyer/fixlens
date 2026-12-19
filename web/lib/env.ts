// Server-only configuration. Every external service is optional: without keys
// FixLens runs in "local mode" (local search, text/example input, in-memory limits).
import "server-only";

const get = (name: string) => process.env[name]?.trim() || undefined;

export const env = {
  geminiKey: get("GEMINI_API_KEY"),
  geminiModel: get("GEMINI_MODEL") ?? "gemini-3.1-flash-lite",
  geminiVisionModel: get("GEMINI_VISION_MODEL") ?? get("GEMINI_MODEL") ?? "gemini-3.1-flash-lite",
  qdrantUrl: get("QDRANT_URL"),
  qdrantKey: get("QDRANT_API_KEY"),
  denseModel: (get("DENSE_MODEL") ?? "sentence-transformers/all-minilm-l6-v2").toLowerCase(),
  upstashUrl: get("UPSTASH_REDIS_REST_URL"),
  upstashToken: get("UPSTASH_REDIS_REST_TOKEN"),
  adminToken: get("ADMIN_TOKEN"),
};

export const hasGemini = () => Boolean(env.geminiKey);
export const hasQdrant = () => Boolean(env.qdrantUrl);
export const hasUpstash = () => Boolean(env.upstashUrl && env.upstashToken);
