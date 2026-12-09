"""Local or remote Qdrant storage for RFP passage embeddings."""

from __future__ import annotations

import logging
import uuid
from typing import Any

from schemas import Chunk

try:
    from qdrant_client import QdrantClient
    from qdrant_client.models import (
        Distance, FieldCondition, Filter, HasIdCondition, MatchAny, MatchValue,
        PointStruct, Range, VectorParams,
    )
except ImportError:
    QdrantClient = None

logger = logging.getLogger(__name__)


class VectorStoreError(Exception):
    """A vector-store operation could not be completed."""


class QdrantVectorStore:
    def __init__(
        self, host: str = "localhost", port: int = 6333, collection_name: str = "rfp_chunks",
        dim: int = 2048, path: str | None = None,
    ):
        self.collection_name = collection_name
        self.dim = dim
        self.client: Any = None
        self._collection_initialized = False
        if QdrantClient is not None:
            try:
                self.client = (QdrantClient(path=path, force_disable_check_same_thread=True)
                               if path else QdrantClient(host=host, port=port))
            except Exception as exc:
                logger.warning("Qdrant is unavailable: %s", exc)

    def _ensure_collection(self) -> None:
        if self.client is None:
            raise VectorStoreError("Qdrant is unavailable.")
        if not self._collection_initialized:
            if not self.client.collection_exists(self.collection_name):
                self.client.create_collection(
                    self.collection_name, vectors_config=VectorParams(size=self.dim, distance=Distance.COSINE)
                )
            actual_dim = self.client.get_collection(self.collection_name).config.params.vectors.size
            if actual_dim != self.dim:
                raise VectorStoreError(f"The existing collection uses {actual_dim} dimensions, expected {self.dim}.")
            self._collection_initialized = True

    @staticmethod
    def _point_id_from_chunk_id(chunk_id: str) -> str:
        return str(uuid.uuid5(uuid.NAMESPACE_DNS, f"rfp_chunk:{chunk_id}"))

    def upsert_points(self, chunks_with_vectors: list[tuple[Chunk, list[float]]], *,
                      embed_model: str | None = None) -> int:
        if not chunks_with_vectors:
            return 0
        self._ensure_collection()
        points = [
            PointStruct(
                id=self._point_id_from_chunk_id(chunk.chunk_id), vector=vector,
                payload={
                    "bid_id": chunk.bid_id, "doc_type": chunk.doc_type,
                    "addendum_number": str(chunk.addendum_number) if chunk.addendum_number is not None else "",
                    "file_name": chunk.file_name, "page_start": chunk.page_start, "page_end": chunk.page_end,
                    "section": chunk.section, "kind": chunk.kind, "chunk_id": chunk.chunk_id,
                    "text": chunk.text[:500], "embed_model": embed_model,
                },
            )
            for chunk, vector in chunks_with_vectors
        ]
        self.client.upsert(self.collection_name, points=points, wait=True)
        return len(points)

    @staticmethod
    def _conditions(filters: dict) -> list:
        conditions = []
        for field, plural in (("bid_id", "bid_ids"), ("doc_type", "doc_types"),
                              ("file_name", "file_names"), ("addendum_number", "addendum_numbers"),
                              ("embed_model", None)):
            if plural and filters.get(plural):
                values = [str(v) for v in filters[plural]]
                if len(values) == 1:
                    conditions.append(FieldCondition(key=field, match=MatchValue(value=values[0])))
                else:
                    conditions.append(FieldCondition(key=field, match=MatchAny(any=values)))
            elif filters.get(field) is not None:
                conditions.append(FieldCondition(key=field, match=MatchValue(value=str(filters[field]))))
        if filters.get("min_page_start") is not None:
            conditions.append(FieldCondition(key="page_start", range=Range(gte=filters["min_page_start"])))
        if filters.get("max_page_end") is not None:
            conditions.append(FieldCondition(key="page_end", range=Range(lte=filters["max_page_end"])))
        return conditions

    def search(self, query_vector: list[float], filters: dict | None = None, limit: int = 10) -> list[dict]:
        self._ensure_collection()
        filters = filters or {}
        conditions = self._conditions(filters)
        points = self.client.query_points(
            self.collection_name, query=query_vector, limit=limit,
            query_filter=Filter(must=conditions) if conditions else None,
            with_payload=True,
        ).points
        minimum = filters.get("min_addendum_number")
        return [
            {**point.payload, "score": point.score} for point in points if point.payload
            and (minimum is None or int(point.payload.get("addendum_number") or 0) >= minimum)
        ]

    def delete_by_payload_filter(self, filter_dict: dict, *, keep_chunk_ids: list[str] | None = None) -> int:
        self._ensure_collection()
        conditions = self._conditions(filter_dict)
        if not conditions:
            return 0
        outstanding = (
            [HasIdCondition(has_id=[self._point_id_from_chunk_id(cid) for cid in keep_chunk_ids])]
            if keep_chunk_ids else None
        )
        filter_ = Filter(must=conditions, must_not=outstanding)
        count = self.client.count(self.collection_name, count_filter=filter_, exact=True).count
        if count:
            self.client.delete(self.collection_name, points_selector=filter_, wait=True)
        return count

    def rebuild_collection(self) -> None:
        self._ensure_collection()
        self.client.delete_collection(self.collection_name)
        self._collection_initialized = False
        self._ensure_collection()

    def get_collection_info(self) -> dict:
        self._ensure_collection()
        info = self.client.get_collection(self.collection_name)
        return {
            "collection_name": self.collection_name, "dim": info.config.params.vectors.size,
            "distance": info.config.params.vectors.distance.name, "point_count": info.points_count,
        }

    def close(self) -> None:
        if self.client is not None:
            self.client.close()
