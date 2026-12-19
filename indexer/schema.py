"""Data model shared by every indexer stage (mirrors web/lib/types.ts)."""

from typing import Literal

from pydantic import BaseModel, Field

# Normalized [x0, y0, x1, y1] in 0..1, origin at the image's top-left corner.
BBox = tuple[float, float, float, float]

SafetyFlag = Literal["mains", "battery", "heat"]


class Region(BaseModel):
    id: str
    label: str
    bbox: BBox
    description: str = ""
    origin: Literal["gemini", "pdf", "manual"] = "gemini"


class Step(BaseModel):
    n: int
    text: str
    image_region_id: str | None = None
    check_question: str | None = None


class Page(BaseModel):
    id: str
    source: Literal["ifixit", "pdf"]
    device: str
    model: str
    title: str
    section: str
    page_no: int
    image_url: str
    source_url: str
    license: str
    caption: str = ""
    error_codes: list[str] = Field(default_factory=list)
    parts: list[str] = Field(default_factory=list)
    regions: list[Region] = Field(default_factory=list)
    steps: list[Step] = Field(default_factory=list)
    # Not in the spec's minimal model, but needed for grouping, attribution and safety.
    doc_id: str
    doc_title: str
    doc_pages: int
    author: str = ""
    safety: list[SafetyFlag] = Field(default_factory=list)
    captioned: bool = False

    def search_text(self) -> str:
        """Text that gets embedded (dense) and tokenized (BM25)."""
        parts = [
            self.model,
            self.doc_title,
            self.title,
            self.section,
            self.caption,
            " ".join(self.error_codes),
            " ".join(self.parts),
            " ".join(s.text for s in self.steps),
            " ".join(r.label for r in self.regions),
        ]
        return "\n".join(p for p in parts if p)
