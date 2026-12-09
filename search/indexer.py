"""Incremental indexing into SQLite and Qdrant."""

from __future__ import annotations

import logging
import time
from pathlib import Path

import numpy as np

from config.settings import get_settings
from core.embeddings import EmbeddingClient
from core.limiter import RateLimiter
from core.tracing import Tracer
from ingestion.report import ingest_folder
from schemas import Chunk, ParsedDocument
from search.chunker import chunk_document, estimate_tokens
from search.keyword_store import FileRegistry, KeywordStore
from search.vector_store import QdrantVectorStore

logger = logging.getLogger(__name__)


class Indexer:
    def __init__(
        self, keyword_store: KeywordStore, vector_store: QdrantVectorStore,
        file_registry: FileRegistry, embedding_client: EmbeddingClient | None,
        tracer: Tracer | None = None, rate_limiter: RateLimiter | None = None,
    ):
        self.keyword_store = keyword_store
        self.vector_store = vector_store
        self.file_registry = file_registry
        self.embedding_client = embedding_client
        self.tracer = tracer
        self.rate_limiter = rate_limiter
        self.cfg = get_settings()

    def index_bid(
        self, bid_path: Path, bid_id: str, *, force: bool = False, embed_model: str | None = None,
    ) -> dict:
        documents, ingestion = ingest_folder(bid_path, bid_id=bid_id, parsed_root=self.cfg.PARSSED_DIR)
        for document in documents:
            document.chunks = chunk_document(document, self.cfg)
        report = self.index_documents(documents, bid_id, embed_model=embed_model, force=force)
        report["files_seen"] = len(ingestion.files)
        report["files_failed"] += ingestion.failed_count
        report["files_unchanged"] = report["files_skipped"]
        report["files_skipped"] += ingestion.skipped_count
        report["warnings"] = [*ingestion.warnings, *report["warnings"]]
        return report

    def index_documents(
        self, documents: list[ParsedDocument], bid_id: str, *,
        embed_model: str | None = None, force: bool = False,
    ) -> dict:
        start = time.monotonic()
        model = embed_model or self.cfg.EMBED_MODEL
        client = self.embedding_client
        calls_before = getattr(client, "api_calls", 0)
        hits_before = getattr(client, "cache_hits", 0)
        semantic_available = client is not None and self.vector_store.client is not None
        report = {
            "files_seen": len(documents), "files_indexed": 0, "files_skipped": 0,
            "files_failed": 0, "chunks_added": 0, "degraded": False, "warnings": [],
        }

        for doc in documents:
            existing = self.file_registry.get_document(bid_id, doc.file_name)
            same_content = (existing is not None and existing["file_hash"] == doc.file_hash
                            and existing["embed_model"] == model
                            and existing["index_version"] == FileRegistry.INDEX_VERSION)
            has_vectors = same_content and existing["status"] == "indexed"
            keep_existing = (has_vectors and not semantic_available) or (
                same_content and not force and (has_vectors or not semantic_available)
            )
            if keep_existing:
                report["files_skipped"] += 1
                report["degraded"] |= not has_vectors
                if force:
                    report["warnings"].append(f"{doc.file_name}: kept its previous semantic index.")
                continue

            chunks = doc.chunks or []
            if not chunks:
                report["files_failed"] += 1
                report["warnings"].append(f"{doc.file_name}: no searchable text was found.")
                continue
            if not all(c.bid_id == bid_id for c in chunks):
                doc.bid_id = bid_id
                chunks = chunk_document(doc, self.cfg)

            embedded = False
            if semantic_available:
                try:
                    self._embed(chunks, model)
                    embedded = True
                except Exception as exc:
                    logger.warning("Could not index vectors for %s: %s", doc.file_name, exc)
                    semantic_available = False
                    if has_vectors:
                        report["files_skipped"] += 1
                        report["warnings"].append(f"{doc.file_name}: kept its previous semantic index.")
                        continue
            if not embedded:
                for chunk in chunks:
                    chunk.embedded = False
                report["degraded"] = True

            # Keyword rows are authoritative. Vectors whose rows are absent or unembedded
            # are filtered from retrieval even if cleanup fails after an interrupted write.
            self.keyword_store.replace_document(bid_id, doc.file_name, chunks)
            if self.vector_store.client is not None:
                try:
                    self.vector_store.delete_by_payload_filter(
                        {"bid_id": bid_id, "file_name": doc.file_name},
                        keep_chunk_ids=[c.chunk_id for c in chunks] if embedded else [],
                    )
                except Exception as exc:
                    logger.warning("Could not remove obsolete vectors for %s: %s", doc.file_name, exc)

            self.file_registry.update_file_record(
                doc.file_hash, bid_id, doc.file_name, doc.file_name, doc.doc_type,
                doc.addendum_number, len(chunks), "indexed" if embedded else "keyword_only",
                model, page_count=len(doc.pages),
            )
            report["files_indexed"] += 1
            report["chunks_added"] += len(chunks)

        if report["degraded"]:
            report["warnings"].append(
                "Some documents are available through keyword search. Reindex when embeddings are available."
            )
        return {
            **report,
            "embedding_calls": getattr(client, "api_calls", 0) - calls_before,
            "cache_hits": getattr(client, "cache_hits", 0) - hits_before,
            "duration_seconds": time.monotonic() - start,
        }

    def _embed(self, chunks: list[Chunk], model: str) -> None:
        if self.embedding_client is None:
            raise RuntimeError("The embedding provider is unavailable.")
        if self.rate_limiter is not None:
            self.rate_limiter.acquire()
        vectors = np.asarray(self.embedding_client.embed_passages([c.embed_text or c.text for c in chunks]))
        expected_shape = (len(chunks), self.vector_store.dim)
        if (vectors.shape != expected_shape or not np.isfinite(vectors).all()
                or not (np.linalg.norm(vectors, axis=1) > 0).all()):
            raise ValueError(f"Embedding response must contain {expected_shape[1]} values per chunk.")
        self.vector_store.upsert_points(list(zip(chunks, vectors.tolist())), embed_model=model)
        for chunk in chunks:
            chunk.embedded = True

    def repair_embeddings(self, chunk_ids: list[str] | None = None) -> dict:
        rows = [self.keyword_store.get_chunk(cid) for cid in chunk_ids] if chunk_ids is not None else (
            self.keyword_store.list_chunks()
        )
        rows = [row for row in rows if row is not None and not row["embedded"]]
        if not rows:
            return {"repaired": 0, "failed": 0, "total": 0}
        try:
            chunks = [Chunk.model_validate({
                **row, "token_count": max(1, estimate_tokens(row["text"])), "ordinal": 1,
            }) for row in rows]
            self._embed(chunks, self.cfg.EMBED_MODEL)
            self.keyword_store.add_chunks(chunks)
        except Exception as exc:
            logger.warning("Could not repair embeddings: %s", exc)
            return {"repaired": 0, "failed": len(rows), "total": len(rows)}
        return {"repaired": len(rows), "failed": 0, "total": len(rows)}

    def list_bids(self) -> list[dict]:
        return self.file_registry.list_bids()

    def delete_bid(self, bid_id: str) -> dict:
        vectors = self.vector_store.delete_by_payload_filter({"bid_id": bid_id}) if self.vector_store.client else 0
        chunks = self.keyword_store.delete_by_bid_id(bid_id)
        self.file_registry.delete_bid(bid_id)
        return {"keyword_store_deleted": chunks, "vector_store_deleted": vectors}
