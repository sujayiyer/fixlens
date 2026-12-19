// Shared types. Page/Region/Step mirror indexer/schema.py.

/** Normalized [x0, y0, x1, y1] in 0..1, origin top-left. */
export type BBox = [number, number, number, number];

export interface Region {
  id: string;
  label: string;
  bbox: BBox;
  description: string;
  origin: "gemini" | "pdf" | "manual";
}

export interface Step {
  n: number;
  text: string;
  image_region_id: string | null;
  check_question: string | null;
}

export type SafetyFlag = "mains" | "battery" | "heat";

export interface Page {
  id: string;
  source: "ifixit" | "pdf";
  device: string;
  model: string;
  title: string;
  section: string;
  page_no: number;
  image_url: string;
  source_url: string;
  license: string;
  caption: string;
  error_codes: string[];
  parts: string[];
  regions: Region[];
  steps: Step[];
  doc_id: string;
  doc_title: string;
  doc_pages: number;
  author: string;
  safety: SafetyFlag[];
  captioned: boolean;
}

export interface PhotoReading {
  device_guess: string;
  model_guess: string;
  error_code: string | null;
  led_state: string | null;
  symptom: string;
  confidence: number;
  /** How the reading was produced; "text" and "example" work without a Gemini key. */
  via: "gemini" | "text" | "example";
}

export type TraceStepName = "read" | "plan" | "search" | "verify" | "locate" | "cache";

export interface TraceEvent {
  step: TraceStepName;
  ms: number;
  tokens: number;
  confidence: number | null;
  detail: string;
}

export interface Candidate {
  pageId: string;
  score: number;
}

export interface FixCard {
  id: string;
  kind: "safety" | "step";
  pageId: string | null;
  title: string;
  lines: string[];
  checkQuestion: string;
  regionId: string | null;
}

export interface FixState {
  docId: string;
  matchedPageId: string;
  cards: FixCard[];
  index: number;
  status: "active" | "done" | "escalated";
  alternatives: string[]; // page ids from other guides, best first
  history: { cardId: string; outcome: FixEvent }[];
}

export type FixEvent = "worked" | "didnt_work";

export interface AnalyzeResult {
  status: "match" | "refused";
  reading: PhotoReading;
  pageId: string | null;
  region: Region | null;
  confidence: number;
  candidates: Candidate[];
  fix: FixState | null;
  mode: { vision: boolean; search: "qdrant" | "local" };
  cached: boolean;
}

export type StreamEvent =
  | { type: "trace"; event: TraceEvent }
  | { type: "result"; result: AnalyzeResult }
  | { type: "error"; message: string; retryAfter?: number };
