"""Save page images as compressed WebP under web/public/pages/."""

from io import BytesIO
from pathlib import Path

from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
PAGES_DIR = REPO_ROOT / "web" / "public" / "pages"
MAX_SIDE = 1600
QUALITY = 78


def save_webp(data: bytes, page_id: str) -> str:
    """Re-encode image bytes as WebP (drops EXIF) and return its public URL."""
    PAGES_DIR.mkdir(parents=True, exist_ok=True)
    with Image.open(BytesIO(data)) as img:
        img = img.convert("RGB")
        img.thumbnail((MAX_SIDE, MAX_SIDE))
        img.save(PAGES_DIR / f"{page_id}.webp", "WEBP", quality=QUALITY, method=6)
    return f"/pages/{page_id}.webp"


def page_image_path(page_id: str) -> Path:
    return PAGES_DIR / f"{page_id}.webp"
