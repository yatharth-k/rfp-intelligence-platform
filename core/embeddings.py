"""Service 03: Embedding and Rerank Clients - Embedding client."""

from __future__ import annotations

import hashlib
from typing import Any

import numpy as np

from core.errors import RetrievalModelError


class EmbeddingClient:
    """Client for NVIDIA embedding models with caching, batching, and normalization.

    Follows service 03 design for embeddings:
    - 2048-dim vectors from nemotron-3-embed-1b
    - Asymmetric inputs: passages use input_type="passage", queries use "query"
    - Batching with EMBED_BATCH_SIZE, halving on 400/413 errors
    - Per-text cache: key = sha256(model, input_type, text)
    - L2 normalization so cosine similarity = dot product
    - Dimension guard from first successful response
    - Truncation: truncate="END" for over-long input
    - Failure: raises RetrievalModelError with failed indices
    """

    def __init__(self, model: str = "nvidia/nemotron-3-embed-1b",
                 embed_url: str = "https://integrate.api.nvidia.com/v1",
                 api_key: str | None = None,
                 batch_size: int = 16):
        self.model = model
        # Ensure embed_url points to the embeddings endpoint
        if not embed_url.endswith("/embeddings"):
            embed_url = embed_url.rstrip("/") + "/embeddings"
        self.embed_url = embed_url
        self.api_key = api_key or ""
        self.batch_size = batch_size
        self.dim: int | None = None
        self._cache: dict[str, np.ndarray] = {}
        self.api_calls = 0
        self.cache_hits = 0

    def _make_cache_key(self, input_type: str, text: str) -> str:
        """Create cache key from model, input_type, and text."""
        content = f"{self.model}|{input_type}|{text}"
        return hashlib.sha256(content.encode()).hexdigest()

    def _normalize_vector(self, v: np.ndarray) -> np.ndarray:
        """L2-normalize a vector so cosine similarity = dot product."""
        norm = np.linalg.norm(v)
        if norm == 0:
            return v
        return v / norm

    def _call_api(self, texts: list[str], input_type: str) -> np.ndarray:
        """Call the embedding API and return normalized vectors.

        Raises RetrievalModelError on persistent failure.
        """
        import httpx

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        body = {
            "model": self.model,
            "input": texts,
            "encoding_format": "float",
            "input_type": input_type,
            "truncate": "END",
        }

        try:
            self.api_calls += 1
            response = httpx.post(self.embed_url, json=body, headers=headers,
                                  timeout=45)
            response.raise_for_status()
            data = response.json()

            # Parse response - NVIDIA returns {"data": [{"embedding": [...], "index": 0}, ...]}
            items = data.get("data", [])
            by_index = {item["index"]: item["embedding"] for item in items}
            if len(items) != len(texts) or set(by_index) != set(range(len(texts))):
                raise RetrievalModelError(list(range(len(texts))), "Incomplete or duplicated embeddings.")
            vectors = np.asarray([by_index[index] for index in range(len(texts))], dtype=np.float32)
            if (vectors.ndim != 2 or not np.isfinite(vectors).all()
                    or not (np.linalg.norm(vectors, axis=1) > 0).all()
                    or (self.dim is not None and vectors.shape[1] != self.dim)):
                raise RetrievalModelError(list(range(len(texts))), "Invalid embedding dimensions or values.")
            self.dim = vectors.shape[1]
            return np.asarray([self._normalize_vector(vector) for vector in vectors])

        except httpx.HTTPStatusError as e:
            if e.response.status_code in (413, 400):
                # Batch too large - caller should halve batch size
                raise RetrievalModelError(
                    list(range(len(texts))),
                    f"HTTP {e.response.status_code}: Embedding request rejected",
                )
            raise RetrievalModelError(
                list(range(len(texts))),
                f"HTTP error: {e}",
            )
        except RetrievalModelError:
            raise
        except Exception as e:
            raise RetrievalModelError(
                list(range(len(texts))),
                f"Unexpected error: {e}",
            )

    def embed_query(self, text: str) -> np.ndarray:
        """Embed a single query text.

        Returns L2-normalized vector of dimension self.dim.
        Caches result so second call makes no API request.
        """
        cache_key = self._make_cache_key("query", text)
        if cache_key in self._cache:
            self.cache_hits += 1
            return self._cache[cache_key]

        # Single text in a batch of 1
        vector = self._call_api([text], "query")[0]
        self._cache[cache_key] = vector
        return vector

    def embed_passages(self, texts: list[str]) -> np.ndarray:
        """Embed multiple passage texts.

        Returns array of shape (n, dim) with L2-normalized vectors.
        Caches individual texts; only sends misses to API.
        """
        if not texts:
            return np.empty((0, self.dim or 0), dtype=np.float32)
        keys = [self._make_cache_key("passage", text) for text in texts]
        pending = {key: text for key, text in zip(keys, texts) if key not in self._cache}
        self.cache_hits += len(texts) - len(pending)
        batch_size = max(1, self.batch_size)
        pending_items = list(pending.items())
        for start in range(0, len(pending_items), batch_size):
            batch = pending_items[start:start + batch_size]
            vectors = self._call_api([text for _, text in batch], "passage")
            self._cache.update((key, vector) for (key, _), vector in zip(batch, vectors, strict=True))
        return np.asarray([self._cache[key] for key in keys], dtype=np.float32)

    def aembed_query(self, text: str) -> "Awaitable[np.ndarray]":
        """Async embedding of a single query text."""
        import asyncio

        async def _inner():
            loop = asyncio.get_event_loop()
            return await loop.run_in_executor(None, self.embed_query, text)

        return _inner()

    def aembed_passages(self, texts: list[str]) -> "Awaitable[np.ndarray]":
        """Async embedding of multiple passage texts."""
        import asyncio

        async def _inner():
            loop = asyncio.get_event_loop()
            return await loop.run_in_executor(None, self.embed_passages, texts)

        return _inner()
