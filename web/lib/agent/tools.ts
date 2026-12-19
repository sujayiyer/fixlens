// Agent tools: read_photo, search_manuals, get_page, locate_region, next_step.
import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getDocPages, getPage, knownModels, searchText } from "../corpus";
import { hasGemini, hasQdrant } from "../env";
import { getExample } from "../examples";
import { locateOnPage, readPhoto, verifyMatch } from "../gemini";
import { qdrantHybridSearch } from "../qdrant";
import { localSearch, missingTerms, termCoverage, tokenize } from "../search/local";
import type { Candidate, FixEvent, FixState, Page, PhotoReading, Region } from "../types";
import { advance } from "./fixMachine";
import type { SubQuery } from "./planner";

export type Image = { data: Uint8Array; mediaType: string };

export interface AgentInput {
  image?: Image;
  text?: string;
  exampleId?: string;
}

/** Thrown when we can't read the input at all (e.g. a photo but no Gemini key). */
export class NeedsInputError extends Error {}

const ERROR_CODE = /\b(?:E|ERR|ERROR)[\s-]?\d{2,4}\b|\b[A-Z]{2,4}-\d{2,4}\b/i;
const RRF_K = 60;

function readingFromText(text: string): PhotoReading {
  const lower = text.toLowerCase();
  const model = knownModels().find((m) => lower.includes(m.toLowerCase())) ?? "";
  return {
    device_guess: "",
    model_guess: model,
    error_code: text.match(ERROR_CODE)?.[0].toUpperCase() ?? null,
    led_state: null,
    symptom: text.trim(),
    confidence: 0.6,
    via: "text",
  };
}

async function exampleImage(src: string): Promise<Image> {
  const data = await readFile(path.join(process.cwd(), "public", src));
  return { data: new Uint8Array(data), mediaType: "image/webp" };
}

// ---- read_photo -------------------------------------------------------------

export async function read_photo(input: AgentInput): Promise<{ reading: PhotoReading; tokens: number; image: Image | null }> {
  const example = input.exampleId ? getExample(input.exampleId) : undefined;
  if (input.exampleId && !example) throw new NeedsInputError("Unknown example.");
  const image = input.image ?? (example ? await exampleImage(example.image) : null);

  if (image && hasGemini()) {
    const { reading, tokens } = await readPhoto(image, knownModels(), input.text);
    return { reading, tokens, image };
  }
  if (example) return { reading: { ...example.reading, via: "example" }, tokens: 0, image };
  if (input.text?.trim()) return { reading: readingFromText(input.text), tokens: 0, image: null };
  throw new NeedsInputError(
    "Reading photos needs a Gemini API key, which isn't set up yet. Describe the problem in words, or try an example.",
  );
}

// ---- search_manuals ---------------------------------------------------------

export async function search_manuals(queries: SubQuery[], filters: { model?: string } = {}): Promise<Candidate[]> {
  const search = hasQdrant() ? qdrantHybridSearch : async (q: string, o: { model?: string }) => localSearch(q, o);
  const fused = new Map<string, number>();
  for (const q of queries) {
    const hits = await search(q.query, { model: filters.model, limit: 20 });
    hits.forEach((hit, rank) => fused.set(hit.pageId, (fused.get(hit.pageId) ?? 0) + 1 / (RRF_K + rank + 1)));
  }
  return [...fused.entries()]
    .map(([pageId, score]) => ({ pageId, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

// ---- verify (Gemini when available, lexical coverage otherwise) -------------

export async function verify(
  image: Image | null,
  reading: PhotoReading,
  candidates: Candidate[],
): Promise<{ pageId: string | null; score: number; tokens: number; reason: string }> {
  const pages = candidates.slice(0, 3).map((c) => getPage(c.pageId)).filter((p): p is Page => !!p);
  if (!pages.length) return { pageId: null, score: 0, tokens: 0, reason: "no candidates" };

  if (hasGemini()) {
    const { output, tokens } = await verifyMatch(image, reading.symptom, pages);
    const best = pages[output.best_index];
    return { pageId: best?.id ?? null, score: best ? output.score : 0, tokens, reason: output.reason };
  }
  // No Gemini: keep the search ranking; confidence = key-term coverage of the top page,
  // counting words from its whole guide (a single step rarely repeats every keyword).
  const query = [reading.symptom, reading.error_code ?? ""].join(" ");
  const top = pages[0];
  const text = getDocPages(top.doc_id).map(searchText).join("\n");
  const score = Math.max(termCoverage(query, searchText(top)), 0.9 * termCoverage(query, text));
  const { unknown, absent } = missingTerms(query, text);
  const gaps = [...absent, ...unknown.map((t) => `${t}?`)];
  return {
    pageId: top.id,
    score,
    tokens: 0,
    reason: `key-term coverage, no Gemini key${gaps.length ? ` · missing: ${gaps.join(", ")}` : ""}`,
  };
}

// ---- get_page / locate_region / next_step -----------------------------------

export function get_page(pageId: string): Page {
  const page = getPage(pageId);
  if (!page) throw new Error(`Unknown page ${pageId}`);
  return page;
}

function overlap(a: string, b: string): number {
  const tb = new Set(tokenize(b));
  return tokenize(a).filter((t) => tb.has(t)).length;
}

export async function locate_region(pageId: string, target: string): Promise<{ region: Region | null; tokens: number; via: string }> {
  const page = get_page(pageId);
  if (page.regions.length) {
    const best = [...page.regions].sort(
      (a, b) => overlap(target, `${b.label} ${b.description}`) - overlap(target, `${a.label} ${a.description}`),
    )[0];
    return { region: best, tokens: 0, via: `stored (${best.origin})` };
  }
  if (hasGemini()) {
    const { label, bbox, tokens } = await locateOnPage(page, target);
    return { region: { id: `${pageId}-located`, label, bbox, description: target, origin: "gemini" }, tokens, via: "gemini" };
  }
  return { region: null, tokens: 0, via: "none (no stored regions, no Gemini key)" };
}

export function next_step(state: FixState, event: FixEvent): FixState {
  return advance(state, event);
}
