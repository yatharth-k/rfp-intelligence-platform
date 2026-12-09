"""Retrieve bid-scoped passages and preserve their citation metadata."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from agents.state import BidState
from config.settings import get_settings
from schemas import DocType, FieldSpec
from search.engine import SearchEngine, SearchMode

logger = logging.getLogger(__name__)


class RetrievalRequest:
    def __init__(
        self, bid_id: str | list[str], field: str | None, queries: list[str],
        doc_types: list[DocType] | None, addendum_numbers: list[int] | None, top_k: int = 4,
        broaden: bool = False, feedback: str | None = None, mode: str = SearchMode.FUSION,
    ):
        self.bid_id = bid_id if isinstance(bid_id, list) else [bid_id]
        self.field = field
        self.queries = queries
        self.doc_types = doc_types or []
        self.addendum_numbers = addendum_numbers or []
        self.top_k = top_k
        self.broaden = broaden
        self.feedback = feedback
        self.mode = mode


@dataclass
class RetrievalResult:
    field: str | None
    evidence: list[dict]
    degraded: list[str]
    queries_used: list[str]


async def retrieve(
    req: RetrievalRequest, state: BidState, search_engine: SearchEngine, query_rewriter=None,
) -> RetrievalResult:
    evidence: dict[str, dict[str, Any]] = {}
    degraded = []
    for query in req.queries:
        mode = SearchMode.RERANK if req.broaden else req.mode
        result = search_engine.search(
            query, mode=mode, top_k=req.top_k,
            filters={"bid_ids": req.bid_id, "doc_types": req.doc_types, "addendum_numbers": req.addendum_numbers},
            rewrite_query=query_rewriter is not None,
        )
        if result["degraded"]:
            degraded.append(f"retrieval:{mode}")
        for rank, hit in enumerate(result["results"], 1):
            text = hit.get("text", "").strip()
            if hit["bid_id"] not in req.bid_id or not text:
                continue
            row = {**hit, "text": text[:3600], "page": hit["page_start"], "score": 1 / rank}
            previous = evidence.get(hit["chunk_id"])
            if previous is None or row["score"] > previous["score"]:
                evidence[hit["chunk_id"]] = row
    rows = sorted(evidence.values(), key=lambda hit: -hit["score"])[:req.top_k]
    for index, row in enumerate(rows, 1):
        row["evidence_id"] = f"E{index}"
    return RetrievalResult(req.field, rows, list(dict.fromkeys(degraded)), req.queries)


async def retrieve_for_fields(
    bid_id: str, specs: list[FieldSpec], *, state: BidState, search_engine: SearchEngine,
    query_rewriter=None,
) -> dict[str, RetrievalResult]:
    results = {}
    cfg = get_settings()
    for spec in specs:
        query = f"{spec.name.replace('_', ' ')} {spec.description}"
        req = RetrievalRequest(
            bid_id=bid_id, field=spec.name, queries=[query], doc_types=spec.doc_types, addendum_numbers=[],
            top_k=max(cfg.EVIDENCE_CHUNKS_PER_FIELD, spec.evidence_required),
        )
        results[spec.name] = await retrieve(req, state, search_engine, query_rewriter)
    return results
