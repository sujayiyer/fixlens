// Runs evals/golden.jsonl against a running FixLens (/api/analyze).
//
//   node evals/run_evals.ts [--base http://localhost:3000] [--baseline path/to/results.json]
//
// Metrics: hit@1, hit@3 (page if expected_page_id is set, else guide), mean region IoU
// (cases with expected_bbox), and correct-refusal rate. Gemini-backed responses are
// cached by input hash in evals/.cache/ so re-runs stay inside the free-tier quota.
// Writes evals/results.json and web/data/eval-results.json (shown on /admin/metrics).
// With --baseline, exits 1 if hit@3 dropped by more than 5 points.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

type BBox = [number, number, number, number];

interface Case {
  id: string;
  text?: string;
  example?: string;
  image?: string; // file in evals/images/
  expected_doc_ids?: string[];
  expected_page_id?: string;
  expected_bbox?: BBox;
  expect_refusal?: boolean;
}

interface Analyze {
  status: "match" | "refused";
  pageId: string | null;
  region: { bbox: BBox } | null;
  candidates: { pageId: string }[];
  mode: { vision: boolean; search: string };
}

const ROOT = path.resolve(import.meta.dirname, "..");
const CACHE_DIR = path.join(ROOT, "evals", ".cache");
const DROP_LIMIT = 0.05;

const { values: args } = parseArgs({
  options: { base: { type: "string", default: "http://localhost:3000" }, baseline: { type: "string" } },
});

/** ADMIN_TOKEN from the environment or the repo-root .env.local (lets evals skip the rate limit). */
function adminToken(): string {
  if (process.env.ADMIN_TOKEN) return process.env.ADMIN_TOKEN;
  const envFile = path.join(ROOT, ".env.local");
  if (!existsSync(envFile)) return "";
  const line = readFileSync(envFile, "utf8").split("\n").find((l) => l.startsWith("ADMIN_TOKEN="));
  return line?.slice("ADMIN_TOKEN=".length).trim() ?? "";
}
const TOKEN = adminToken();

const docOf = (pageId: string) => pageId.replace(/-\d+$/, "");

function iou(a: BBox, b: BBox): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const area = (r: BBox) => (r[2] - r[0]) * (r[3] - r[1]);
  return inter / (area(a) + area(b) - inter || 1);
}

async function analyze(c: Case): Promise<Analyze> {
  const form = new FormData();
  if (c.text) form.set("text", c.text);
  if (c.example) form.set("example", c.example);
  let imageBytes: Buffer | null = null;
  if (c.image) {
    imageBytes = readFileSync(path.join(ROOT, "evals", "images", c.image));
    form.set("image", new Blob([new Uint8Array(imageBytes)]), c.image);
  }
  const key = createHash("sha256")
    .update(JSON.stringify([c.text, c.example]))
    .update(imageBytes ?? "")
    .digest("hex")
    .slice(0, 24);
  const cacheFile = path.join(CACHE_DIR, `${key}.json`);
  if (existsSync(cacheFile)) return JSON.parse(readFileSync(cacheFile, "utf8")) as Analyze;

  const res = await fetch(`${args.base}/api/analyze`, {
    method: "POST",
    body: form,
    headers: TOKEN ? { "x-admin-token": TOKEN } : {},
  });
  const lines = (await res.text()).trim().split("\n").map((l) => JSON.parse(l));
  const last = lines.at(-1);
  if (last?.type !== "result") throw new Error(`${c.id}: ${last?.message ?? res.status}`);
  const result = last.result as Analyze;
  if (result.mode.vision) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(result));
  }
  return result;
}

function ranked(r: Analyze): string[] {
  const ids = r.candidates.map((c) => c.pageId);
  return r.pageId ? [r.pageId, ...ids.filter((id) => id !== r.pageId)] : ids;
}

function isHit(c: Case, pageIds: string[]): boolean {
  if (c.expected_page_id) return pageIds.includes(c.expected_page_id);
  return pageIds.some((id) => c.expected_doc_ids?.includes(docOf(id)));
}

async function main() {
  const cases = readFileSync(path.join(ROOT, "evals", "golden.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Case);

  const details = [];
  let mode = "";
  for (const c of cases) {
    const r = await analyze(c);
    mode = `${r.mode.vision ? "gemini" : "no-gemini"} + ${r.mode.search}`;
    const list = ranked(r);
    const refused = r.status === "refused";
    details.push({
      id: c.id,
      inCorpus: !c.expect_refusal,
      hit1: !c.expect_refusal && !refused && isHit(c, list.slice(0, 1)),
      hit3: !c.expect_refusal && isHit(c, list.slice(0, 3)),
      refusalCorrect: c.expect_refusal ? refused : !refused,
      iou: c.expected_bbox && r.region ? iou(c.expected_bbox, r.region.bbox) : c.expected_bbox ? 0 : null,
      got: r.pageId ?? `refused (${list.slice(0, 2).join(", ")})`,
    });
  }

  const inCorpus = details.filter((d) => d.inCorpus);
  const ious = details.map((d) => d.iou).filter((v): v is number => v !== null);
  const share = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 1000 : 0);
  const results = {
    at: new Date().toISOString(),
    mode,
    cases: details.length,
    hit_at_1: share(inCorpus.filter((d) => d.hit1).length, inCorpus.length),
    hit_at_3: share(inCorpus.filter((d) => d.hit3).length, inCorpus.length),
    mean_iou: ious.length ? Math.round((ious.reduce((a, b) => a + b, 0) / ious.length) * 1000) / 1000 : null,
    refusal_accuracy: share(details.filter((d) => d.refusalCorrect).length, details.length),
    details,
  };

  writeFileSync(path.join(ROOT, "evals", "results.json"), JSON.stringify(results, null, 2) + "\n");
  const { details: _omit, ...summary } = results;
  writeFileSync(path.join(ROOT, "web", "data", "eval-results.json"), JSON.stringify(summary, null, 2) + "\n");

  console.table(details.map(({ id, hit1, hit3, refusalCorrect, got }) => ({ id, hit1, hit3, refusalCorrect, got })));
  console.log(summary);

  if (args.baseline && existsSync(args.baseline)) {
    const base = JSON.parse(readFileSync(args.baseline, "utf8")) as { hit_at_3: number };
    const drop = base.hit_at_3 - results.hit_at_3;
    console.log(`hit@3: baseline ${base.hit_at_3} → now ${results.hit_at_3}`);
    if (drop > DROP_LIMIT) {
      console.error(`hit@3 dropped by ${(drop * 100).toFixed(1)} points (limit ${DROP_LIMIT * 100}).`);
      process.exit(1);
    }
  }
}

await main();
