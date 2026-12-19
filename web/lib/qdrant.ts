// Hybrid search on Qdrant Cloud (dense + BM25, fused with RRF) via the REST API.
// Embeddings are computed server-side by Qdrant Cloud Inference, so no model runs here.
import "server-only";
import { env } from "./env";
import type { Candidate } from "./types";

const COLLECTION = "pages";
const PREFETCH = 20;

interface QueryResponse {
  result: { points: { score: number; payload?: { id?: string } }[] };
}

export async function qdrantHybridSearch(
  query: string,
  opts: { model?: string; limit?: number } = {},
): Promise<Candidate[]> {
  if (!env.qdrantUrl) throw new Error("QDRANT_URL is not set");
  const filter = opts.model ? { must: [{ key: "model", match: { value: opts.model } }] } : undefined;
  const body = {
    prefetch: [
      { query: { text: query, model: env.denseModel }, using: "dense", limit: PREFETCH, filter },
      { query: { text: query, model: "qdrant/bm25" }, using: "bm25", limit: PREFETCH, filter },
    ],
    query: { fusion: "rrf" },
    limit: opts.limit ?? 8,
    with_payload: ["id"],
  };
  const res = await fetch(`${env.qdrantUrl.replace(/\/$/, "")}/collections/${COLLECTION}/points/query`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(env.qdrantKey ? { "api-key": env.qdrantKey } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Qdrant query failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as QueryResponse;
  return data.result.points
    .filter((p) => p.payload?.id)
    .map((p) => ({ pageId: p.payload!.id!, score: p.score }));
}
