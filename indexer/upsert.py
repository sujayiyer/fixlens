"""Upsert Pages into Qdrant with named vectors: `dense` + `bm25` (sparse).

Without QDRANT_URL this uses Qdrant's embedded local mode (indexer/out/qdrant)
and computes embeddings on this machine with fastembed. With QDRANT_URL it uses
Qdrant Cloud Inference, so the same `models.Document` calls embed server-side.
"""

import os
import uuid

from qdrant_client import QdrantClient, models

from indexer.config import COLLECTION, OUT_DIR, SPARSE_MODEL, dense_dim, dense_model, qdrant_cloud
from indexer.schema import Page

BATCH = 32
# Large fields stay out of the payload; the web app reads them from the corpus file.
PAYLOAD_EXCLUDE = {"regions", "steps"}
INDEXED_FIELDS = ("device", "model", "error_codes", "doc_id")


def get_client() -> QdrantClient:
    if qdrant_cloud():
        return QdrantClient(
            url=os.environ["QDRANT_URL"],
            api_key=os.environ.get("QDRANT_API_KEY"),
            cloud_inference=True,
            timeout=60,
        )
    return QdrantClient(path=str(OUT_DIR / "qdrant"))


def point_id(page_id: str) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f"fixlens:{page_id}"))


def ensure_collection(client: QdrantClient, recreate: bool = False) -> None:
    if recreate and client.collection_exists(COLLECTION):
        client.delete_collection(COLLECTION)
    if client.collection_exists(COLLECTION):
        return
    client.create_collection(
        COLLECTION,
        vectors_config={"dense": models.VectorParams(size=dense_dim(), distance=models.Distance.COSINE)},
        sparse_vectors_config={"bm25": models.SparseVectorParams(modifier=models.Modifier.IDF)},
    )
    if qdrant_cloud():  # local mode has no payload indexes
        for field in INDEXED_FIELDS:
            client.create_payload_index(COLLECTION, field, models.PayloadSchemaType.KEYWORD)


def _point(page: Page) -> models.PointStruct:
    text = page.search_text()
    return models.PointStruct(
        id=point_id(page.id),
        vector={
            "dense": models.Document(text=text, model=dense_model()),
            "bm25": models.Document(text=text, model=SPARSE_MODEL),
        },
        payload=page.model_dump(exclude=PAYLOAD_EXCLUDE),
    )


def upsert_pages(pages: list[Page], recreate: bool = False) -> int:
    client = get_client()
    try:
        ensure_collection(client, recreate=recreate)
        for i in range(0, len(pages), BATCH):
            client.upsert(COLLECTION, points=[_point(p) for p in pages[i : i + BATCH]])
        return client.count(COLLECTION).count
    finally:
        client.close()
