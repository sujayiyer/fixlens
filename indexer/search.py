"""CLI hybrid search: python -m indexer.search "E-217 thermal runaway" [--model ...]

Dense + BM25 prefetch, fused with Reciprocal Rank Fusion (RRF).
"""

import argparse

from qdrant_client import models

from indexer.config import COLLECTION, SPARSE_MODEL, dense_model, load_env_file
from indexer.upsert import get_client

PREFETCH = 20


def hybrid_search(query: str, limit: int = 5, model: str | None = None) -> list[models.ScoredPoint]:
    flt = None
    if model:
        flt = models.Filter(must=[models.FieldCondition(key="model", match=models.MatchValue(value=model))])
    client = get_client()
    try:
        result = client.query_points(
            COLLECTION,
            prefetch=[
                models.Prefetch(query=models.Document(text=query, model=dense_model()), using="dense", limit=PREFETCH, filter=flt),
                models.Prefetch(query=models.Document(text=query, model=SPARSE_MODEL), using="bm25", limit=PREFETCH, filter=flt),
            ],
            query=models.FusionQuery(fusion=models.Fusion.RRF),
            limit=limit,
            with_payload=True,
        )
        return result.points
    finally:
        client.close()


def main() -> None:
    load_env_file()
    parser = argparse.ArgumentParser(description="Hybrid search over indexed pages")
    parser.add_argument("query")
    parser.add_argument("--limit", type=int, default=5)
    parser.add_argument("--model", help="filter by device model, e.g. 'Prusa i3 MK3'")
    args = parser.parse_args()
    for rank, point in enumerate(hybrid_search(args.query, args.limit, args.model), start=1):
        p = point.payload or {}
        print(f"{rank}. {point.score:.4f}  {p.get('id')}  {p.get('doc_title')} — {p.get('title')}")


if __name__ == "__main__":
    main()
