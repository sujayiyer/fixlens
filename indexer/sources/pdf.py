"""PDF manual → one Page per PDF page: WebP image, text blocks as Regions, numbered steps.

Only use openly licensed manuals (e.g. Prusa's CC-licensed handbooks); pass the
license string explicitly so it is shown as attribution.
"""

import re
from pathlib import Path

import pymupdf

from indexer.images import save_webp
from indexer.schema import Page, Region, Step

RENDER_DPI = 150
MIN_BLOCK_CHARS = 12  # skip page numbers, stray labels
_NUMBERED = re.compile(r"^\s*(\d{1,2})[.)]\s+(.+)")


def _regions(page: pymupdf.Page, page_id: str) -> list[Region]:
    w, h = page.rect.width, page.rect.height
    regions: list[Region] = []
    for i, (x0, y0, x1, y1, text, *_rest) in enumerate(page.get_text("blocks")):
        text = " ".join(text.split())
        if len(text) < MIN_BLOCK_CHARS:
            continue
        regions.append(
            Region(
                id=f"{page_id}-b{i}",
                label=text[:60],
                bbox=(x0 / w, y0 / h, x1 / w, y1 / h),
                description=text,
                origin="pdf",
            )
        )
    return regions


def _steps(text: str) -> list[Step]:
    steps = []
    for line in text.splitlines():
        match = _NUMBERED.match(line)
        if match:
            steps.append(Step(n=int(match.group(1)), text=match.group(2).strip()))
    return steps


def _section(page: pymupdf.Page) -> str:
    """Use the largest-font line as the section heading."""
    best, best_size = "", 0.0
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                if span["size"] > best_size and span["text"].strip():
                    best, best_size = span["text"].strip(), span["size"]
    return best[:80]


def load_pdf(path: Path, *, device: str, model: str, source_url: str, license: str) -> list[Page]:
    doc_id = f"pdf-{path.stem.lower()}"
    pages: list[Page] = []
    with pymupdf.open(path) as doc:
        for i, page in enumerate(doc, start=1):
            page_id = f"{doc_id}-{i:03d}"
            png = page.get_pixmap(dpi=RENDER_DPI).tobytes("png")
            text = page.get_text()
            pages.append(
                Page(
                    id=page_id,
                    source="pdf",
                    device=device,
                    model=model,
                    title=f"{path.stem} p.{i}",
                    section=_section(page),
                    page_no=i,
                    image_url=save_webp(png, page_id),
                    source_url=f"{source_url}#page={i}",
                    license=license,
                    regions=_regions(page, page_id),
                    steps=_steps(text),
                    doc_id=doc_id,
                    doc_title=doc.metadata.get("title") or path.stem,
                    doc_pages=doc.page_count,
                )
            )
    return pages
