// Orchestrates read → plan → search → verify → locate, emitting a trace event per step.
import "server-only";
import { createHash } from "node:crypto";
import { knownModels } from "../corpus";
import { hasGemini, hasQdrant } from "../env";
import { GeminiRateLimitError } from "../gemini";
import { recordRun } from "../metrics";
import { cacheGet, cacheSet } from "../ratelimit";
import type { AnalyzeResult, StreamEvent, TraceEvent, TraceStepName } from "../types";
import { startFix } from "./fixMachine";
import { plan } from "./planner";
import { type AgentInput, locate_region, NeedsInputError, read_photo, search_manuals, verify } from "./tools";

export const REFUSE_BELOW = 0.45;
const MODEL_FILTER_MIN_CONFIDENCE = 0.6;

function cacheKey(r: { error_code: string | null; device_guess: string; model_guess: string; symptom: string }) {
  const raw = [r.error_code ?? "", r.device_guess, r.model_guess, r.symptom.toLowerCase().trim()].join("|");
  return createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export async function* runAgent(input: AgentInput): AsyncGenerator<StreamEvent> {
  const trace: TraceEvent[] = [];
  const started = Date.now();
  let t = Date.now();
  const emit = (step: TraceStepName, tokens: number, confidence: number | null, detail: string): StreamEvent => {
    const event = { step, ms: Date.now() - t, tokens, confidence, detail };
    trace.push(event);
    t = Date.now();
    return { type: "trace", event };
  };
  const finish = async (status: "match" | "refused" | "error", confidence: number, cached = false) =>
    recordRun({
      at: started,
      status,
      confidence,
      cached,
      totalMs: Date.now() - started,
      tokens: trace.reduce((s, e) => s + e.tokens, 0),
      trace,
    }).catch(() => {});

  try {
    const { reading, tokens, image } = await read_photo(input);
    yield emit("read", tokens, reading.confidence, `${reading.via}: ${reading.symptom}`);

    const key = cacheKey(reading);
    const hit = await cacheGet<AnalyzeResult>(key);
    if (hit) {
      yield emit("cache", 0, hit.confidence, "same problem seen in the last 24 h");
      await finish(hit.status, hit.confidence, true);
      yield { type: "result", result: { ...hit, reading, cached: true } };
      return;
    }

    const queries = plan(reading);
    yield emit("plan", 0, null, queries.map((q) => `${q.kind}: ${q.query}`).join(" · "));

    const filterModel =
      reading.confidence >= MODEL_FILTER_MIN_CONFIDENCE && knownModels().includes(reading.model_guess)
        ? reading.model_guess
        : undefined;
    const candidates = await search_manuals(queries, { model: filterModel });
    yield emit("search", 0, null, `${hasQdrant() ? "Qdrant hybrid" : "local BM25"} → ${candidates.length} candidates${filterModel ? ` (model: ${filterModel})` : ""}`);

    const verdict = await verify(image, reading, candidates);
    const refused = !verdict.pageId || verdict.score < REFUSE_BELOW;
    yield emit("verify", verdict.tokens, verdict.score, `${refused ? "refused" : "match"} · ${verdict.reason}`);

    let region = null;
    if (!refused && verdict.pageId) {
      const located = await locate_region(verdict.pageId, reading.symptom);
      region = located.region;
      yield emit("locate", located.tokens, null, region ? `${region.label} · ${located.via}` : located.via);
    }

    const alternatives = candidates.map((c) => c.pageId).filter((id) => id !== verdict.pageId);
    const result: AnalyzeResult = {
      status: refused ? "refused" : "match",
      reading,
      pageId: refused ? null : verdict.pageId,
      region,
      confidence: verdict.score,
      candidates: candidates.slice(0, refused ? 2 : 5),
      fix: refused || !verdict.pageId ? null : startFix(verdict.pageId, alternatives),
      mode: { vision: hasGemini(), search: hasQdrant() ? "qdrant" : "local" },
      cached: false,
    };
    await cacheSet(key, result);
    await finish(result.status, result.confidence);
    yield { type: "result", result };
  } catch (err) {
    await finish("error", 0);
    if (err instanceof GeminiRateLimitError) {
      yield {
        type: "error",
        message: "FixLens has hit the free Gemini limit for now. Please try again shortly.",
        retryAfter: err.retryAfter,
      };
    } else if (err instanceof NeedsInputError) {
      yield { type: "error", message: err.message };
    } else {
      console.error("agent run failed", err);
      yield { type: "error", message: "Something went wrong while analysing. Please try again." };
    }
  }
}
