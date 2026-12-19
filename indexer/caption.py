"""Enrich Pages with error codes, parts, safety flags, captions and regions.

`enrich_offline` is rule-based and always runs (no key needed).
`caption_with_gemini` runs only when GEMINI_API_KEY is set; results are cached
by content hash in indexer/out/cache/ so re-runs don't spend free-tier quota.
"""

import hashlib
import os
import re
import time
from pathlib import Path

from pydantic import BaseModel

from indexer.images import page_image_path
from indexer.schema import Page, Region, SafetyFlag, Step

CACHE_DIR = Path(__file__).resolve().parent / "out" / "cache" / "caption"
MIN_GAP_S = 4.5  # stay under ~15 requests/minute on the free tier

_ERROR_CODE = re.compile(r"\b(?:E|ERR|ERROR)[\s-]?\d{2,4}\b|\b[A-Z]{2,4}-\d{2,4}\b")
_SAFETY_WORDS: dict[SafetyFlag, tuple[str, ...]] = {
    "mains": ("unplug", "power off", "turn off", "mains", "power cord", "power supply", "psu"),
    "battery": ("battery", "batteries", "li-ion", "lithium-ion", "lipo"),
    "heat": ("hot", "heat", "nozzle temperature", "hotend", "hot end", "heatbed", "heated bed", "cool down"),
}


def _codes(text: str) -> list[str]:
    found = {m.group(0).upper().replace(" ", "-") for m in _ERROR_CODE.finditer(text)}
    return sorted(found)


def _safety(text: str) -> list[SafetyFlag]:
    lower = text.lower()
    return [flag for flag, words in _SAFETY_WORDS.items() if any(w in lower for w in words)]


def enrich_offline(page: Page, doc_text: str) -> Page:
    """Rule-based enrichment. `doc_text` is the whole guide, so safety flags
    found anywhere in it apply to every step of that guide."""
    text = page.search_text()
    page.error_codes = sorted(set(page.error_codes) | set(_codes(text)))
    page.safety = sorted(set(page.safety) | set(_safety(doc_text)))
    if not page.caption:
        page.caption = f"{page.doc_title}: {page.title}"
    if page.steps and page.page_no == page.doc_pages:
        page.steps[-1].check_question = page.steps[-1].check_question or "Did that fix the problem?"
    return page


# ---- Gemini -----------------------------------------------------------------


class _RegionOut(BaseModel):
    label: str
    box_2d: list[int]  # Gemini convention: [ymin, xmin, ymax, xmax] in 0..1000
    description: str


class _CaptionOut(BaseModel):
    caption: str
    error_codes: list[str]
    parts: list[str]
    regions: list[_RegionOut]
    check_question: str


PROMPT = """You are indexing a repair-guide page for a {model} ({device}).
Guide: {doc_title}. Step: {title}.
Step text:
{steps}

Look at the image and return JSON:
- caption: 1-2 sentences describing what the image shows and what the step does.
- error_codes: any error/fault codes visible or mentioned (empty list if none).
- parts: physical parts visible or mentioned.
- regions: up to 4 important areas the user should look at, each with label,
  box_2d [ymin, xmin, ymax, xmax] normalized to 0-1000, and description.
- check_question: one yes/no question the user can answer to confirm this step worked."""

_last_call = 0.0


def _cache_key(page: Page, model: str) -> str:
    raw = page_image_path(page.id).read_bytes() + page.search_text().encode() + model.encode()
    return hashlib.sha256(raw).hexdigest()[:32]


def _call_gemini(page: Page, model: str) -> _CaptionOut:
    from google import genai
    from google.genai import errors, types

    global _last_call
    client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
    prompt = PROMPT.format(
        model=page.model,
        device=page.device,
        doc_title=page.doc_title,
        title=page.title,
        steps="\n".join(f"{s.n}. {s.text}" for s in page.steps) or "(none)",
    )
    image = types.Part.from_bytes(data=page_image_path(page.id).read_bytes(), mime_type="image/webp")
    config = types.GenerateContentConfig(
        response_mime_type="application/json", response_schema=_CaptionOut, temperature=0.2
    )
    for attempt in range(4):
        time.sleep(max(0.0, MIN_GAP_S - (time.monotonic() - _last_call)))
        _last_call = time.monotonic()
        try:
            resp = client.models.generate_content(model=model, contents=[image, prompt], config=config)
            return _CaptionOut.model_validate_json(resp.text or "{}")
        except errors.APIError as exc:
            if exc.code != 429 or attempt == 3:
                raise
            time.sleep(20 * (attempt + 1))  # free-tier rate limit: back off
    raise RuntimeError("unreachable")


def _to_region(page_id: str, i: int, r: _RegionOut) -> Region | None:
    if len(r.box_2d) != 4:
        return None
    y0, x0, y1, x1 = (max(0, min(1000, v)) / 1000 for v in r.box_2d)
    if x1 <= x0 or y1 <= y0:
        return None
    return Region(id=f"{page_id}-r{i}", label=r.label, bbox=(x0, y0, x1, y1), description=r.description)


def caption_with_gemini(page: Page) -> Page:
    model = os.environ.get("GEMINI_VISION_MODEL") or os.environ.get("GEMINI_MODEL")
    if not model:
        raise RuntimeError("Set GEMINI_VISION_MODEL (or GEMINI_MODEL) in .env.local")
    cache = CACHE_DIR / f"{_cache_key(page, model)}.json"
    if cache.exists():
        out = _CaptionOut.model_validate_json(cache.read_text())
    else:
        out = _call_gemini(page, model)
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        cache.write_text(out.model_dump_json())

    page.caption = out.caption
    page.error_codes = sorted(set(page.error_codes) | {c.upper() for c in out.error_codes})
    page.parts = sorted(set(page.parts) | set(out.parts))
    regions = [_to_region(page.id, i, r) for i, r in enumerate(out.regions)]
    page.regions = [r for r in regions if r] or page.regions
    if page.steps and out.check_question:
        page.steps[-1].check_question = out.check_question
    elif not page.steps:
        page.steps = [Step(n=1, text=out.caption, check_question=out.check_question)]
    if page.regions and page.steps:
        page.steps[0].image_region_id = page.regions[0].id
    page.captioned = True
    return page


def gemini_enabled() -> bool:
    return bool(os.environ.get("GEMINI_API_KEY"))
