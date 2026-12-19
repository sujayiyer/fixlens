"""Indexer CLI.

  uv run --project indexer python -m indexer.run --source ifixit --device "Prusa i3 MK3"
  uv run --project indexer python -m indexer.run --source pdf --pdf manual.pdf --device ... --license ...

Writes indexer/out/pages.jsonl, web/data/corpus.json (used by the web app) and
upserts into Qdrant (local mode unless QDRANT_URL is set).
"""

import argparse
import json
from collections import defaultdict
from pathlib import Path

from indexer.caption import caption_with_gemini, enrich_offline, gemini_enabled
from indexer.config import OUT_DIR, REPO_ROOT, load_env_file, qdrant_cloud
from indexer.schema import Page, Region
from indexer.sources.ifixit import fetch_category
from indexer.sources.pdf import load_pdf
from indexer.upsert import upsert_pages

CORPUS_FILE = REPO_ROOT / "web" / "data" / "corpus.json"
MANUAL_REGIONS = Path(__file__).resolve().parent / "manual_regions.json"


def _parse() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Build the FixLens page index")
    p.add_argument("--source", choices=["ifixit", "pdf"], required=True)
    p.add_argument("--device", action="append", required=True, help="iFixit category (repeatable)")
    p.add_argument("--pdf", type=Path, help="PDF path (source=pdf)")
    p.add_argument("--model", help="device model name (source=pdf)")
    p.add_argument("--source-url", default="", help="public URL of the PDF (source=pdf)")
    p.add_argument("--license", default="", help="license of the PDF, shown as attribution")
    p.add_argument("--caption", choices=["auto", "on", "off"], default="auto", help="Gemini captioning")
    p.add_argument("--no-upsert", action="store_true")
    p.add_argument("--recreate", action="store_true", help="drop and recreate the Qdrant collection")
    return p.parse_args()


def _collect(args: argparse.Namespace) -> list[Page]:
    if args.source == "ifixit":
        return [page for device in args.device for page in fetch_category(device)]
    if not (args.pdf and args.license):
        raise SystemExit("--pdf and --license are required for source=pdf")
    return load_pdf(args.pdf, device=args.device[0], model=args.model or args.device[0],
                    source_url=args.source_url, license=args.license)


def _apply_manual_regions(pages: list[Page]) -> None:
    """Hand-annotated regions (indexer/manual_regions.json) for pages without Gemini regions."""
    if not MANUAL_REGIONS.exists():
        return
    manual = json.loads(MANUAL_REGIONS.read_text())
    for page in pages:
        if page.id in manual and not page.regions:
            page.regions = [Region(**r, origin="manual") for r in manual[page.id]]
            if page.steps:
                page.steps[0].image_region_id = page.regions[0].id


def _enrich(pages: list[Page], caption: str) -> None:
    doc_text: dict[str, str] = defaultdict(str)
    for page in pages:
        doc_text[page.doc_id] += "\n" + page.search_text()
    use_gemini = caption == "on" or (caption == "auto" and gemini_enabled())
    if caption == "on" and not gemini_enabled():
        raise SystemExit("--caption on needs GEMINI_API_KEY in .env.local")
    for i, page in enumerate(pages, start=1):
        if use_gemini:
            print(f"  captioning {i}/{len(pages)} {page.id}")
            caption_with_gemini(page)
        enrich_offline(page, doc_text[page.doc_id])
    _apply_manual_regions(pages)


def _write(pages: list[Page]) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    with (OUT_DIR / "pages.jsonl").open("w") as f:
        for page in pages:
            f.write(page.model_dump_json() + "\n")
    CORPUS_FILE.parent.mkdir(parents=True, exist_ok=True)
    CORPUS_FILE.write_text(json.dumps([p.model_dump() for p in pages], indent=1, ensure_ascii=False))


def main() -> None:
    load_env_file()
    args = _parse()
    pages = _collect(args)
    print(f"collected {len(pages)} pages, {sum(len(p.steps) for p in pages)} step lines")
    _enrich(pages, args.caption)
    _write(pages)
    print(f"wrote {OUT_DIR / 'pages.jsonl'} and {CORPUS_FILE.relative_to(REPO_ROOT)}")
    if not args.no_upsert:
        where = "Qdrant Cloud" if qdrant_cloud() else "local Qdrant (indexer/out/qdrant)"
        print(f"upserted → {where}: {upsert_pages(pages, recreate=args.recreate)} points")


if __name__ == "__main__":
    main()
