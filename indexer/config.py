"""Settings from the environment, with ../.env.local loaded if present."""

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent / "out"

COLLECTION = "pages"
# Same model id works for local fastembed and Qdrant Cloud Inference.
DEFAULT_DENSE_MODEL = "sentence-transformers/all-minilm-l6-v2"
SPARSE_MODEL = "Qdrant/bm25"
DENSE_DIMS = {
    "sentence-transformers/all-minilm-l6-v2": 384,
    "baai/bge-small-en-v1.5": 384,
    "mixedbread-ai/mxbai-embed-large-v1": 1024,
}


def load_env_file(path: Path = REPO_ROOT / ".env.local") -> None:
    """Minimal KEY=VALUE loader; real environment variables win."""
    if not path.exists():
        return
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        if value and key.strip() not in os.environ:
            os.environ[key.strip()] = value


def dense_model() -> str:
    return (os.environ.get("DENSE_MODEL") or DEFAULT_DENSE_MODEL).lower()


def dense_dim() -> int:
    model = dense_model()
    if model in DENSE_DIMS:
        return DENSE_DIMS[model]
    return int(os.environ["DENSE_DIM"])  # required for models not listed above


def qdrant_cloud() -> bool:
    return bool(os.environ.get("QDRANT_URL"))
