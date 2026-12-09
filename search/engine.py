"""Keyword, semantic, hybrid, and reranked retrieval."""

from __future__ import annotations

import logging
from enum import StrEnum

from search.hybrid import rrf_fuse

logger = logging.getLogger(__name__)


class SearchMode(StrEnum):
    BM25 = "bm25"
    VECTOR = "vector"
    FUSION = "fusion"
    RERANK = "rerank"

    @classmethod
    def resolve(cls, mode: str) -> str:
        return {"dense": cls.VECTOR, "hybrid": cls.FUSION, "hybrid_rerank": cls.RERANK}.get(mode, mode)


class SearchEngine:
    def __init__(self, keyword_store, vector_store, embedding_client=None, query_rewriter=None, reranker=None):
        self.keyword_store = keyword_store
        self.vector_store = vector_store
        self.embedding_client = embedding_client
        self.query_rewriter = query_rewriter
        self.reranker = reranker

    def search(self, query: str, *, filters: dict | None = None, mode: str = SearchMode.FUSION,
               top_k: int = 20, rewrite_query: bool = True) -> dict:
        mode = SearchMode.resolve(mode)
        if mode not in {SearchMode.BM25, SearchMode.VECTOR, SearchMode.FUSION, SearchMode.RERANK}:
            raise ValueError(f"Unknown search mode: {mode}")
        keyword_query = query
        if rewrite_query and self.query_rewriter:
            try:
                keyword_query = self.query_rewriter.rewrite(query, filters)
            except Exception as exc:
                logger.warning("Query rewrite failed: %s", exc)

        degraded = False
        candidates = max(top_k * 4, 20)
        keyword = self.keyword_store.search(keyword_query, filters, limit=candidates) if mode != SearchMode.VECTOR else []
        for row in keyword:
            row["bm25_score"] = -(row.get("rank_score") or 0.0)

        vector = []
        if mode != SearchMode.BM25:
            try:
                vector = self._search_vector(query, filters, candidates)
            except Exception as exc:
                logger.warning("Semantic retrieval is unavailable: %s", exc)
                degraded = True

        if mode == SearchMode.BM25:
            results = keyword
        elif mode == SearchMode.VECTOR:
            results = vector
        else:
            results = rrf_fuse(keyword, vector) if vector else keyword
            if mode == SearchMode.RERANK and results:
                try:
                    if self.reranker is None:
                        raise RuntimeError("The reranking provider is unavailable.")
                    results = self.reranker.rerank(query=query, results=results[:candidates], top_n=top_k)
                except Exception as exc:
                    logger.warning("Reranking is unavailable: %s", exc)
                    degraded = True
        return {
            "results": results[:top_k], "mode": mode, "query": query, "search_query": keyword_query,
            "total_count": min(len(results), top_k), "degraded": degraded,
        }

    def _search_vector(self, query: str, filters: dict | None, limit: int) -> list[dict]:
        if self.embedding_client is None:
            raise RuntimeError("The embedding provider is unavailable.")
        payload_filters = {**(filters or {})}
        model = getattr(self.embedding_client, "model", None)
        if model:
            payload_filters["embed_model"] = model
        query_vector = self.embedding_client.embed_query(query)
        matches = self.vector_store.search(list(query_vector), filters=payload_filters, limit=limit * 2)
        results = []
        for match in matches:
            chunk = self.keyword_store.get_chunk(match["chunk_id"])
            if chunk is not None and chunk["embedded"] and chunk["bid_id"] == match["bid_id"]:
                results.append({**chunk, "vector_score": match["score"]})
        return results[:limit]
