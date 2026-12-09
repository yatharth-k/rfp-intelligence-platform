"""NVIDIA cross-encoder reranking."""

from __future__ import annotations

import math
from dataclasses import dataclass

import httpx

from core.errors import RetrievalModelError


@dataclass
class RerankHit:
    index: int
    logit: float
    score01: float


@dataclass
class RerankResult:
    results: list[RerankHit]
    model: str
    metadata: dict


class RerankClient:
    def __init__(
        self, model_name: str = "nvidia/nemotron-3.5-rerank-8b",
        rerank_url: str = "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking",
        batch_size: int = 20, timeout_s: int = 45, api_key: str | None = None,
    ):
        self.model_name = model_name
        self.rerank_url = rerank_url
        self.batch_size = max(1, batch_size)
        self.timeout_s = timeout_s
        self.api_key = api_key

    def rerank(self, query: str, passages: list[str], *, model_name: str | None = None,
               top_n: int = 20) -> RerankResult:
        model = model_name or self.model_name
        headers = {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}
        hits = []
        try:
            for start in range(0, len(passages), self.batch_size):
                batch = passages[start:start + self.batch_size]
                response = httpx.post(
                    self.rerank_url, headers=headers, timeout=self.timeout_s,
                    json={"query": {"text": query}, "passages": [{"text": text} for text in batch],
                          "model": model, "truncate": "END"},
                )
                response.raise_for_status()
                data = response.json()
                rankings = data.get("rankings", data.get("results", data.get("hits", [])))
                if sorted(int(item["index"]) for item in rankings) != list(range(len(batch))):
                    raise ValueError("The reranking provider did not rank every passage.")
                for item in rankings:
                    logit = float(item.get("logit", item.get("score")))
                    if not math.isfinite(logit):
                        raise ValueError("The reranking provider returned an invalid score.")
                    sigmoid = 1.0 / (1.0 + math.exp(-max(-700, min(700, logit))))
                    hits.append(RerankHit(start + int(item["index"]), logit, sigmoid))
        except (ValueError, TypeError, KeyError, httpx.HTTPError) as exc:
            raise RetrievalModelError(list(range(len(passages))), str(exc)) from exc
        hits.sort(key=lambda hit: (-hit.logit, hit.index))
        return RerankResult(hits[:top_n], model, {"rerank_url": self.rerank_url, "query": query})
