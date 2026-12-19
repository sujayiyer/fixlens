"""Fetch iFixit guides for a device category and turn each guide step into a Page.

API docs: https://www.ifixit.com/api/2.0/doc  (public, no key needed).
Content is CC BY-NC-SA; attribution (author + link) is stored on every Page.
"""

import json
import re
import time
from pathlib import Path
from urllib.parse import quote

import httpx

from indexer.images import page_image_path, save_webp
from indexer.schema import Page, Step

API = "https://www.ifixit.com/api/2.0"
LICENSE = "CC BY-NC-SA 3.0"
HEADERS = {"User-Agent": "FixLens-indexer/0.1 (open-source repair assistant)"}
RAW_DIR = Path(__file__).resolve().parent.parent / "out" / "raw" / "ifixit"
REQUEST_GAP_S = 0.5  # be polite to the public API

# iFixit wiki markup: [link|url|text], [guide|id|text], [product|sku|text]
_MARKUP = re.compile(r"\[(?:link|guide|product|wiki)\|[^|\]]*\|([^\]]*)\]")
_BARE_MARKUP = re.compile(r"\[(?:link|guide|product|wiki)\|([^\]|]*)\]")


def clean_text(raw: str) -> str:
    text = _MARKUP.sub(r"\1", raw)
    text = _BARE_MARKUP.sub(r"\1", text)
    text = re.sub(r"'{2,3}|\*{2,3}", "", text)  # wiki bold/italic markers
    return re.sub(r"\s+", " ", text).strip()


def _get_json(client: httpx.Client, path: str, cache_name: str) -> dict:
    """GET with an on-disk cache so re-runs don't hit the API again."""
    cache = RAW_DIR / f"{cache_name}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    time.sleep(REQUEST_GAP_S)
    resp = client.get(f"{API}{path}")
    resp.raise_for_status()
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    cache.write_text(resp.text)
    return resp.json()


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _step_image_url(step: dict) -> str | None:
    media = step.get("media") or {}
    if media.get("type") != "image" or not media.get("data"):
        return None
    image = media["data"][0]
    return image.get("large") or image.get("medium") or image.get("standard")


def _guide_to_pages(client: httpx.Client, guide: dict, device: str) -> list[Page]:
    steps = guide.get("steps") or []
    parts = [p.get("text", "") for p in guide.get("parts") or [] if p.get("text")]
    section = " · ".join(x for x in [(guide.get("type") or "").title(), guide.get("subject")] if x)
    pages: list[Page] = []
    for n, step in enumerate(steps, start=1):
        page_id = f"ifixit-{guide['guideid']}-{n:02d}"
        image_src = _step_image_url(step)
        if not image_src:
            continue  # FixLens needs an image to show and highlight
        image_url = f"/pages/{page_id}.webp"
        if not page_image_path(page_id).exists():
            time.sleep(REQUEST_GAP_S)
            resp = client.get(image_src)
            resp.raise_for_status()
            image_url = save_webp(resp.content, page_id)
        lines = [clean_text(line.get("text_raw", "")) for line in step.get("lines") or []]
        lines = [t for t in lines if t]
        pages.append(
            Page(
                id=page_id,
                source="ifixit",
                device=device,
                model=guide.get("category", ""),
                title=step.get("title") or f"Step {n}",
                section=section,
                page_no=n,
                image_url=image_url,
                source_url=f"{guide['url']}#s{step.get('stepid', '')}",
                license=LICENSE,
                parts=parts,
                steps=[Step(n=i, text=t) for i, t in enumerate(lines, start=1)],
                doc_id=f"ifixit-{guide['guideid']}",
                doc_title=guide.get("title", ""),
                doc_pages=len(steps),
                author=(guide.get("author") or {}).get("username", ""),
            )
        )
    return pages


def fetch_category(category: str, locale: str = "en") -> list[Page]:
    """All guide steps (with images) for one iFixit device category."""
    with httpx.Client(headers=HEADERS, timeout=30, follow_redirects=True) as client:
        cat = _get_json(client, f"/categories/{quote(category)}", f"category-{_slug(category)}")
        ancestors = cat.get("ancestors") or []
        device = ancestors[0] if ancestors else category
        pages: list[Page] = []
        for summary in cat.get("guides") or []:
            if summary.get("locale") != locale:
                continue
            gid = summary["guideid"]
            guide = _get_json(client, f"/guides/{gid}", f"guide-{gid}")
            pages.extend(_guide_to_pages(client, guide, device))
        return pages
