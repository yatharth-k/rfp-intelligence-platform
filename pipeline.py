"""Shared pipeline for the web API and local CLI."""

from __future__ import annotations

import asyncio
from contextlib import ExitStack
from pathlib import Path

from portalocker import Lock
from portalocker.exceptions import LockException

from agents.extraction import run_full_extraction
from agents.qa import answer_question, append_qa_log, build_final_record
from agents.state import init_run
from config.settings import Settings, get_settings
from core.embeddings import EmbeddingClient
from core.llm import LLMGateway
from core.rerank import RerankClient
from ingestion.report import ingest_folder
from search.engine import SearchEngine
from search.indexer import Indexer
from search.keyword_store import FileRegistry, KeywordStore
from search.reranker import Reranker
from search.vector_store import QdrantVectorStore


class Pipeline:
    def __init__(self, settings: Settings | None = None):
        self.cfg = settings or get_settings()
        cfg = self.cfg
        cfg.STORAGE_DIR.mkdir(parents=True, exist_ok=True)
        with ExitStack() as resources:
            try:
                resources.enter_context(Lock(cfg.STORAGE_DIR / "pipeline.lock", timeout=0))
            except LockException as exc:
                raise PipelineInUse(
                    "The index is already open. Use the running API or stop it before opening the index again."
                ) from exc
            self.keyword = KeywordStore(cfg.STORAGE_DIR / "keyword.sqlite")
            resources.callback(self.keyword.close)
            self.registry = FileRegistry(cfg.STORAGE_DIR / "file_registry.sqlite")
            resources.callback(self.registry.close)
            self.vector = QdrantVectorStore(path=str(cfg.STORAGE_DIR / "qdrant"), dim=cfg.EMBED_DIMENSION)
            resources.callback(self.vector.close)
            self._resources = resources.pop_all()
        embed_key = cfg.NVIDIA_EMBED_KEY or cfg.NVIDIA_API_KEY
        embeddings = EmbeddingClient(
            model=cfg.EMBED_MODEL, embed_url=cfg.NVIDIA_BASE_URL, api_key=embed_key,
            batch_size=cfg.EMBED_BATCH_SIZE,
        ) if embed_key and self.vector.client is not None else None
        rerank_key = cfg.NVIDIA_RERANK_KEY or cfg.NVIDIA_API_KEY
        reranker = Reranker(client=RerankClient(
            api_key=rerank_key, model_name=cfg.RERANK_MODEL,
            rerank_url=cfg.RERANK_URL, batch_size=cfg.RERANK_BATCH_SIZE,
        )) if rerank_key else None
        self.llm_key = cfg.NVIDIA_LLM_KEY or cfg.NVIDIA_API_KEY
        self.engine = SearchEngine(self.keyword, self.vector, embeddings, reranker=reranker)
        self.indexer = Indexer(self.keyword, self.vector, self.registry, embeddings)
        self.indexer.cfg = cfg

    def capabilities(self) -> dict:
        return {
            "semantic": self.engine.embedding_client is not None,
            "reranking": self.engine.reranker is not None,
            "extraction": bool(self.llm_key),
        }

    def bid_folder(self, bid_id: str) -> Path:
        folder = self.cfg.DATA_DIR / bid_id
        if folder.resolve().parent != self.cfg.DATA_DIR.resolve():
            raise ValueError("The bid folder must be inside the data directory.")
        return folder

    def ingest(self, bid_id: str, folder_path: str) -> dict:
        folder = self.cfg.PROJECT_ROOT / folder_path
        if not folder.is_dir():
            raise FileNotFoundError(f"Folder not found: {folder_path}")
        docs, report = ingest_folder(folder, bid_id=bid_id, parsed_root=self.cfg.PARSSED_DIR)
        return {
            "bid_id": bid_id, "files_parsed": len(docs), "total_pages": sum(len(doc.pages) for doc in docs),
            "ok_count": report.ok_count, "partial_count": report.partial_count,
            "failed_count": report.failed_count, "skipped_count": report.skipped_count,
            "warnings": report.warnings,
        }

    def index(self, bid_id: str, force: bool = False, folder: Path | None = None) -> dict:
        folder = self.bid_folder(bid_id) if folder is None else folder
        if not folder.is_dir():
            raise FileNotFoundError(f"No document folder exists for {bid_id}. Upload files first.")
        return {"bid_id": bid_id, **self.indexer.index_bid(folder, bid_id, force=force)}

    def search(self, query: str, bids: list[str], mode: str, top_k: int) -> dict:
        return self.engine.search(query, filters={"bid_ids": bids}, mode=mode, top_k=top_k)

    def documents(self, bid_id: str) -> list[dict]:
        docs = self.keyword.list_documents(bid_id)
        for doc in docs:
            record = self.registry.get_document(bid_id, doc["file_name"])
            if record and record["page_count"]:
                doc["page_count"] = record["page_count"]
        return docs

    def chunks(self, bid_id: str, file_name: str) -> list[dict]:
        return self.keyword.list_chunks({"bid_ids": [bid_id], "file_names": [file_name]})

    def _require_bid(self, bid_id: str) -> None:
        if not self.documents(bid_id):
            raise FileNotFoundError(f"No indexed documents for {bid_id}. Index the bid first.")

    def _gateway(self, agent: str) -> LLMGateway | None:
        if not self.llm_key:
            return None
        model = getattr(self.cfg, f"LLM_MODEL_{agent.upper()}") or self.cfg.LLM_MODEL
        return LLMGateway(api_key=self.llm_key, base_url=self.cfg.NVIDIA_BASE_URL, model=model)

    def ask(self, bid_id: str, question: str, mode: str, top_k: int):
        self._require_bid(bid_id)
        state = init_run(bid_id, "ask", question)

        async def run():
            gateway = self._gateway("qa")
            try:
                return await answer_question(
                    question, state=state, search_engine=self.engine, mode=mode, top_k=top_k,
                    llm_gateway=gateway,
                )
            finally:
                if gateway:
                    await gateway.close()

        answer = asyncio.run(run())
        answer.plan["bid_id"] = bid_id
        append_qa_log(question, answer, self.cfg.OUTPUTS_DIR / "qa_log.jsonl")
        return answer

    def extract(self, bid_id: str):
        self._require_bid(bid_id)

        async def run():
            gateway = self._gateway("extract")
            if gateway is None:
                raise ProviderUnavailable("Set NVIDIA_LLM_KEY or NVIDIA_API_KEY to run field extraction.")
            try:
                state = await run_full_extraction(
                    init_run(bid_id, "extract"), llm_gateway=gateway, search_engine=self.engine,
                )
                return build_final_record(state)
            finally:
                await gateway.close()

        record = asyncio.run(run())
        if record.fields and all(field["status"] == "failed" for field in record.fields.values()):
            raise ProviderUnavailable("The extraction provider is unavailable. Check its key and model settings.")
        return record

    def close(self) -> None:
        self._resources.close()


class ProviderUnavailable(RuntimeError):
    """A requested operation needs an available configured model."""


class PipelineInUse(RuntimeError):
    """Another process is using this pipeline's embedded index."""
