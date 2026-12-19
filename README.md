# FixLens

![hit@1](https://img.shields.io/badge/hit%401-86.7%25-brightgreen) ![hit@3](https://img.shields.io/badge/hit%403-100%25-brightgreen) ![refusals](https://img.shields.io/badge/correct%20refusals-90%25-green) ![eval mode](https://img.shields.io/badge/eval%20mode-no--gemini%20%2B%20local-lightgrey)

**Live demo: [fixlens-ten.vercel.app](https://fixlens-ten.vercel.app)** (local mode: no API keys, try the example photos or type a problem)

**Snap what's broken. FixLens finds the exact repair-guide page, highlights the part, and walks you through the fix.**

A multimodal, agentic RAG repair assistant: photo → read → plan → hybrid search → verify → locate → step-by-step fix mode with branching, safety-first steps and a live agent trace.

> Demo GIF: _to record once Gemini is connected (photo → trace → zoom + highlight → "didn't work" branch → metrics)._

## How it works

```mermaid
flowchart LR
  U[Photo or description] --> R[read_photo<br/>Gemini vision]
  R --> P[plan<br/>sub-queries]
  P --> S[search_manuals<br/>dense + BM25, RRF]
  S --> V{verify<br/>Gemini picks best page}
  V -- score < 0.45 --> X[Graceful refusal<br/>2 closest pages]
  V -- match --> L[locate_region<br/>stored bbox or Gemini]
  L --> F[fixMachine<br/>safety → steps → branch]
  subgraph Indexer [indexer/ · Python · runs locally]
    I1[iFixit API / PDF] --> I2[enrich + Gemini captions/regions] --> I3[(Qdrant: dense + bm25)]
    I2 --> I4[web/data/corpus.json + WebP pages]
  end
  I3 -.-> S
  I4 -.-> L
```

Every agent step emits a trace event `{step, ms, tokens, confidence, detail}` that streams to the UI (NDJSON) and is recorded for `/admin/metrics`.

## Runs without API keys ("local mode")

Every external service is optional. With an empty `.env.local`:

| Piece | With keys | Without keys (local mode) |
|---|---|---|
| Photo reading | Gemini vision | Text descriptions + 3 example photos (pre-written readings) |
| Search | Qdrant Cloud hybrid (dense + BM25, RRF) | Indexer: local embedded Qdrant + fastembed · Web: in-process BM25 |
| Verify | Gemini compares your photo with the top 3 pages | Key-term coverage of the matched guide (more conservative) |
| Regions | Gemini captions + bbox fallback | Hand-marked regions on 4 pages (`indexer/manual_regions.json`) |
| Rate limit / cache / metrics | Upstash Redis | In-memory (per server process) |

## Quick start

Requirements: Node 20+, Python 3.11+, [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env.local          # optional: fill in keys later
cd web && npm install && npm run dev  # http://localhost:3000
```

The corpus (`web/data/corpus.json` + `web/public/pages/*.webp`) is committed, so the app works right away. To rebuild it:

```bash
# from the repo root
uv run --project indexer python -m indexer.run --source ifixit --device "Prusa i3 MK3" --device "Prusa i3 MK2" --recreate
uv run --project indexer python -m indexer.search "nozzle clogged, no filament coming out"
```

With `GEMINI_API_KEY` set, `indexer.run` also captions every page and extracts error codes, parts and regions (cached in `indexer/out/cache/`, paced for the free tier). With `QDRANT_URL` set it upserts to Qdrant Cloud instead of the local store. PDFs: `--source pdf --pdf manual.pdf --device ... --license "CC BY-SA 4.0" --source-url ...` (openly licensed manuals only).

## Evals

`evals/golden.jsonl` → `node evals/run_evals.ts --base http://localhost:3000` (server must be running). Metrics: hit@1, hit@3 (page when the case names one, otherwise the guide), mean region IoU, correct-refusal rate. Results go to `evals/results.json` and `/admin/metrics`.

**Current results (real run, 19 Dec 2026, local mode — no Gemini, local BM25):**

| Cases | hit@1 | hit@3 | Mean region IoU | Correct refusals |
|---|---|---|---|---|
| 20 (15 in corpus, 5 not) | 86.7% | 100% | n/a | 90% |

Read these with care:
- The set is **small and mostly text**: 12 text queries, 3 example photos (whose readings are pre-written), 5 out-of-corpus problems. The spec's target is 50 real-photo cases; those need real photos and a Gemini key.
- Labels were written by hand from the corpus, and the keyword search was tuned while building, so these numbers are optimistic for unseen wording.
- No case has `expected_bbox` yet, so IoU isn't measured.
- The 2 wrong refusals ("X axis belt is loose", "Y axis grinding, bearings worn") are wording the guides don't use; keyword matching can't bridge that, Gemini verify should.

CI (`.github/workflows/eval.yml`) runs the evals on every PR and fails if hit@3 drops more than 5 points against `main`. It never commits; results are uploaded as an artifact and the badges above are updated by hand.

## Production pieces

- Upload guardrails: JPG/PNG/WebP only (checked by decoding, not by extension), ≤ 5 MB, EXIF stripped, resized to ≤ 1600 px (browser and server).
- Rate limit 10 analyses / IP / hour; 24 h result cache keyed by (error code, device, symptom).
- Gemini 429s become a friendly message with retry-after; no automatic retries (they burn free quota).
- `/admin/metrics`: sign in with `ADMIN_TOKEN` (exchanged for an httpOnly cookie, never in the URL).
- Keyboard: `W` worked · `D` didn't work · `T` trace. Dark mode, mobile camera capture, paste-to-upload.

## Content and attribution

Repair guides come from [iFixit](https://www.ifixit.com) under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/). Every page shows its guide, step, author and a link to the original. FixLens is a non-commercial project. No copyrighted brand manuals are included.

Current corpus: 9 guides, 73 pages (Prusa i3 MK3 and MK2), 228 step lines.

## Project layout

```
indexer/   Python: iFixit + PDF sources, enrichment, Gemini captions, Qdrant upsert, search CLI
web/       Next.js app: agent (lib/agent), API routes, UI components, corpus data
evals/     golden set + runner
```

## Contributing identity

Commits in this repo must be authored by `sujayiyer` (with Claude as the only allowed co-author). Hooks in `.githooks/` enforce this; enable them after cloning:

```bash
git config core.hooksPath .githooks
```
