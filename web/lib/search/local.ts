// In-process BM25 over the corpus: the key-free fallback for Qdrant hybrid search.
import { corpus, searchText } from "../corpus";
import type { Candidate, Page } from "../types";

const K1 = 1.2;
const B = 0.75;
const AXES = new Set(["x", "y", "z"]); // "X axis" vs "Y axis" matters for printers
const STOP = new Set(
  "a an and are as at be but by for from has have how i if in into is it its my no not of on or so that the this to was when with you your does doesnt dont wont isnt".split(" "),
);

export function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((t) => (t.length > 1 || AXES.has(t)) && !STOP.has(t))
    .map(stem);
  // "unclog" should also match "clog", "unscrew" → "screw".
  return words.flatMap((w) => (w.length > 5 && w.startsWith("un") ? [w, w.slice(2)] : [w]));
}

/** Tiny suffix stripper so "bearings"/"bearing", "clogged"/"clog" match. */
function stem(t: string): string {
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ged")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2);
  if (t.length > 4 && /(ss|x|ch|sh)es$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

interface DocStats {
  page: Page;
  tf: Map<string, number>;
  len: number;
}

const docs: DocStats[] = corpus.map((page) => {
  const tokens = tokenize(searchText(page));
  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
  return { page, tf, len: tokens.length };
});
const avgLen = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, docs.length);
const df = new Map<string, number>();
for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);

function idf(term: string): number {
  const n = df.get(term) ?? 0;
  return Math.log(1 + (docs.length - n + 0.5) / (n + 0.5));
}

export function localSearch(query: string, opts: { model?: string; limit?: number } = {}): Candidate[] {
  const terms = [...new Set(tokenize(query))];
  const scored: Candidate[] = [];
  for (const d of docs) {
    if (opts.model && d.page.model !== opts.model) continue;
    let score = 0;
    for (const t of terms) {
      const f = d.tf.get(t);
      if (!f) continue;
      score += idf(t) * ((f * (K1 + 1)) / (f + K1 * (1 - B + (B * d.len) / avgLen)));
    }
    if (score > 0) scored.push({ pageId: d.page.id, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 8);
}

/**
 * Lexical match confidence (0..1) used when no Gemini key is set:
 *   in-corpus share × coverage. Words the corpus has never seen ("dishwasher")
 *   lower the first factor; known words missing from this guide lower the second.
 */
export function termCoverage(query: string, text: string): number {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return 0;
  const known = terms.filter((t) => df.has(t));
  if (!known.length) return 0;
  const textTerms = new Set(tokenize(text));
  let hit = 0;
  let total = 0;
  for (const t of known) {
    total += idf(t);
    if (textTerms.has(t)) hit += idf(t);
  }
  return (known.length / terms.length) * (hit / total);
}

/** Query terms missing from `text` (for the trace): unknown to the corpus, or absent from this guide. */
export function missingTerms(query: string, text: string): { unknown: string[]; absent: string[] } {
  const terms = [...new Set(tokenize(query))];
  const textTerms = new Set(tokenize(text));
  return {
    unknown: terms.filter((t) => !df.has(t)),
    absent: terms.filter((t) => df.has(t) && !textTerms.has(t)),
  };
}
