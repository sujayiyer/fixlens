// The indexed pages (written by `python -m indexer.run` to web/data/corpus.json).
import corpusJson from "@/data/corpus.json";
import type { Page } from "./types";

export const corpus = corpusJson as Page[];

const byId = new Map(corpus.map((p) => [p.id, p]));

export function getPage(id: string): Page | undefined {
  return byId.get(id);
}

/** All pages of one guide/manual, in order. */
export function getDocPages(docId: string): Page[] {
  return corpus.filter((p) => p.doc_id === docId).sort((a, b) => a.page_no - b.page_no);
}

export function knownModels(): string[] {
  return [...new Set(corpus.map((p) => p.model))];
}

export function searchText(p: Page): string {
  return [
    p.model,
    p.doc_title,
    p.title,
    p.section,
    p.caption,
    p.error_codes.join(" "),
    p.parts.join(" "),
    p.steps.map((s) => s.text).join(" "),
    p.regions.map((r) => r.label).join(" "),
  ]
    .filter(Boolean)
    .join("\n");
}
