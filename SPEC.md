# FixLens — Build Spec

> Multimodal agentic RAG repair assistant. A user uploads a photo of a broken device; FixLens identifies the problem, finds the exact manual/guide page, highlights the relevant region, and walks the user through a step-by-step fix.

Build this **milestone by milestone**. Finish one milestone, run its checks, commit, then stop and report before starting the next.

---

## 0. Hard constraints

- **€0 total cost.** Only free tiers, no credit card anywhere. If something would need billing, stop and ask.
- **Deploy target:** Vercel Hobby (non-commercial, functions ≤ 300 s, ≤ 2 GB memory, ≤ 250 MB bundle). **No ML models run on Vercel** — all model calls go to hosted free APIs.
- **Only openly licensed content.** Start with iFixit guides (CC BY-NC-SA — show attribution + link on every page/step). Prusa manuals via a PDF adapter later. No copyrighted brand manuals.
- **Secrets** only in `.env.local` / Vercel env vars. Never commit keys. Add `.env.example`.
- **Model names are config, not code.** Read from env (`GEMINI_MODEL`, `GEMINI_VISION_MODEL`). Pick current free-tier Flash models from Google AI Studio.
- Keep code readable: small files, typed, short functions, comments only where logic isn't obvious.

## 1. Stack

| Layer | Choice |
|---|---|
| Indexer | Python 3.11+, `uv`, PyMuPDF, httpx, google-genai, qdrant-client, pydantic |
| LLM / vision | Gemini API (free tier) |
| Vector DB | Qdrant Cloud free cluster — **hybrid**: dense (Qdrant Cloud Inference, e.g. mxbai-embed-large-v1) + sparse BM25 (Qdrant Cloud Inference). Check Qdrant docs for exact model ids. |
| Web | Next.js (App Router) + TypeScript + Tailwind + shadcn/ui + Framer Motion + Vercel AI SDK (streaming) |
| Cache / rate limit | Upstash Redis free tier (`@upstash/ratelimit`) |
| Images | Compressed WebP in `web/public/pages/` (or Vercel Blob if > ~300 MB) |
| CI / evals | GitHub Actions (public repo) |

## 2. Repo layout

```
fixlens/
├── SPEC.md
├── README.md                 # pitch, GIF, architecture diagram, eval results, attribution
├── .env.example
├── indexer/                  # Python, runs locally / Colab, never on Vercel
│   ├── pyproject.toml
│   ├── sources/
│   │   ├── ifixit.py         # fetch guides for one device category via iFixit API
│   │   └── pdf.py            # PDF → page images + text blocks + bboxes (PyMuPDF)
│   ├── schema.py             # Pydantic models: Page, Region, Step
│   ├── caption.py            # Gemini: page/diagram caption, error codes, parts, regions
│   ├── upsert.py             # → Qdrant (dense + bm25 named vectors + payload)
│   └── run.py                # CLI: python -m indexer.run --source ifixit --device "Prusa i3 MK3S"
├── web/
│   ├── app/
│   │   ├── page.tsx          # landing + drop zone
│   │   ├── fix/[id]/page.tsx # split view: chat | page viewer
│   │   ├── admin/metrics/    # latency, tokens, confidence, eval scores
│   │   └── api/
│   │       ├── analyze/route.ts   # photo → agent run (streaming)
│   │       └── step/route.ts      # fix-mode feedback → next step
│   ├── lib/
│   │   ├── agent/
│   │   │   ├── tools.ts      # read_photo, search_manuals, get_page, locate_region, next_step
│   │   │   ├── planner.ts
│   │   │   ├── fixMachine.ts # step state machine with branches
│   │   │   └── run.ts        # orchestrates the loop, emits trace events
│   │   ├── qdrant.ts
│   │   ├── gemini.ts
│   │   └── ratelimit.ts
│   └── components/
│       ├── DropZone.tsx
│       ├── PageViewer.tsx    # zoom/pan + animated highlight box
│       ├── StepCard.tsx
│       ├── TraceDrawer.tsx
│       └── ConfidenceBadge.tsx
├── evals/
│   ├── golden.jsonl          # {image, expected_page_id, expected_bbox}
│   ├── images/
│   └── run_evals.ts          # hit@1, hit@3, region IoU, refusal correctness
└── .github/workflows/eval.yml
```

## 3. Data model

```ts
Page   { id, source: "ifixit"|"pdf", device, model, title, section, page_no,
         image_url, source_url, license, caption, error_codes[], parts[],
         regions: Region[], steps: Step[] }
Region { id, label, bbox: [x0,y0,x1,y1] /* normalized 0-1 */, description }
Step   { n, text, image_region_id?, check_question? }
```

Qdrant collection `pages`: named vectors `dense` + `bm25` (sparse); payload = Page minus large fields; payload indexes on `device`, `model`, `error_codes`.

## 4. Agent flow (query time)

1. **read_photo(image)** → `{device_guess, model_guess, error_code?, led_state?, symptom, confidence}` (Gemini vision, structured JSON output).
2. **plan** → list of sub-queries (error-code lookup, troubleshooting section, part diagram).
3. **search_manuals(query, filters)** → hybrid search (dense + BM25 fused with RRF), filter by device/model when confident, top 8.
4. **verify** → send user photo + top 3 page images to Gemini; it picks the best match with a score. If best score < threshold → **refuse gracefully** and show 2 candidates.
5. **locate_region(page_id, target)** → bbox from stored regions; fall back to Gemini bbox on the page image.
6. **fix mode** → `fixMachine` turns page steps into cards; each step can carry a `check_question`; user answers Worked / Didn't work → branch to next step or alternative page.
7. Every step emits a **trace event** `{step, ms, tokens, confidence, detail}` streamed to the UI and logged.

Safety: if the fix touches mains power, batteries, or heating elements, first step is always "power off / unplug / let it cool".

## 5. UI requirements (must look premium)

- Landing: one large drop zone ("Drop a photo of what's broken"), mobile camera capture, 3 example photos to try instantly.
- Fix view: chat/steps left, page viewer right. On match: page slides in, zooms to region, highlight box pulses (Framer Motion).
- Step cards with progress bar and **Worked / Didn't work** buttons.
- Trace drawer: timeline read → plan → search → verify → locate with timings.
- Confidence badge (green / amber / red) on every answer.
- Attribution footer on every page (source, license, link).
- Dark mode, skeleton loaders, keyboard shortcuts, fully responsive, Lighthouse ≥ 90.

## 6. Production pieces

- Upstash rate limit: e.g. 10 analyses / IP / hour. Semantic cache: hash of (error_code, device, symptom) → cached result 24 h.
- Upload guardrails: jpg/png/webp only, ≤ 5 MB, strip EXIF, resize to ≤ 1600 px before sending to Gemini.
- Graceful handling of Gemini 429 (free-tier limit): friendly message + retry-after.
- `/admin/metrics`: p50/p95 latency per step, tokens per request, refusal rate, latest eval scores.

## 7. Evals

- `evals/golden.jsonl`: 50 cases (photo → expected page + bbox), including 5 "not in corpus" cases that should be refused.
- Metrics: hit@1, hit@3, mean region IoU, correct-refusal rate.
- `eval.yml`: runs on every PR; fails if hit@3 drops > 5 points vs main. Writes results to `evals/results.json` and the README badge.
- Keep eval runs small enough to stay inside the Gemini free-tier daily quota (cache responses by input hash).

## 8. Milestones

**M1 — Indexer (week 1)**
- iFixit source for ONE device category (e.g. a 3D printer model), ~100–300 guide steps.
- Captioning with Gemini → Page/Region/Step JSON saved to `indexer/out/`.
- Upsert to Qdrant (dense + bm25).
- CLI search: `python -m indexer.search "E-217 thermal runaway"` prints top 5 with scores.
- ✅ Check: 10 manual queries return a sensible top-3.

**M2 — Agent + API (week 2a)**
- `lib/agent/*` with all tools, planner, verify, refusal, trace events.
- `/api/analyze` streaming endpoint.
- ✅ Check: curl with a sample image returns page id, bbox, steps, trace.

**M3 — UI (week 2b)**
- Landing, drop zone, fix view, PageViewer highlight, StepCards, TraceDrawer, ConfidenceBadge.
- ✅ Check: full flow works locally on 3 example photos, mobile included.

**M4 — Fix mode + production (week 3a)**
- fixMachine branching, safety-first steps, rate limit, cache, upload guardrails, 429 handling, `/admin/metrics`.

**M5 — Evals + CI + deploy (week 3b)**
- Golden set, `run_evals.ts`, GitHub Action, README with GIF + architecture diagram + scores.
- Deploy to Vercel Hobby; set env vars in Vercel dashboard.
- ✅ Check: live URL works on phone; eval badge shows real numbers.

## 9. Env vars (`.env.example`)

```
GEMINI_API_KEY=
GEMINI_MODEL=
GEMINI_VISION_MODEL=
QDRANT_URL=
QDRANT_API_KEY=
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
ADMIN_TOKEN=
```

## 10. Definition of done

- Live on Vercel, €0 spent, no card on any account.
- Real eval numbers in README (no invented metrics).
- 60-second demo video: photo → trace → zoom + highlight → one "didn't work" branch → eval dashboard.
