"""HTTP API for indexing, searching, and reviewing RFP documents."""

from __future__ import annotations

import asyncio
import os
import re
import shutil
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path, PureWindowsPath
from tempfile import TemporaryDirectory
from typing import Annotated, Any, Callable, Literal, TypeVar

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, StringConstraints

from ingestion.report import SUPPORTED_EXTENSIONS
from pipeline import Pipeline, ProviderUnavailable

T = TypeVar("T")
SearchModeName = Literal["bm25", "dense", "hybrid", "hybrid_rerank", "vector", "fusion", "rerank"]
BidId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Query = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


@asynccontextmanager
async def lifespan(app: FastAPI):
    loop = asyncio.get_running_loop()
    # SQLite and embedded Qdrant share one worker. Searches cannot observe a
    # partially replaced document, and health checks stay responsive during indexing.
    with ThreadPoolExecutor(max_workers=1, thread_name_prefix="rfp-pipeline") as worker:
        app.state.worker = worker
        app.state.pipeline = await loop.run_in_executor(worker, Pipeline)
        try:
            yield
        finally:
            await loop.run_in_executor(worker, app.state.pipeline.close)


# Local dev origins are always allowed. For deployment, set the ALLOWED_ORIGINS
# environment variable (comma-separated), e.g. "https://my-app.vercel.app".
DEFAULT_ORIGINS = [
    "http://localhost:3000", "http://127.0.0.1:3000",
    "http://localhost:5173", "http://127.0.0.1:5173",
]
EXTRA_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("ALLOWED_ORIGINS", "").split(",")
    if origin.strip()
]

app = FastAPI(title="RFP Intelligence Platform API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=DEFAULT_ORIGINS + EXTRA_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class IngestRequest(BaseModel):
    bid_id: BidId
    folder_path: str


class IndexRequest(BaseModel):
    bid_id: BidId
    force: bool = False


class SearchRequest(BaseModel):
    query: Query
    bid_ids: list[BidId] = Field(default_factory=list)
    top_k: int = Field(default=5, ge=1, le=50)
    mode: SearchModeName = "fusion"


class AskRequest(BaseModel):
    bid_id: BidId
    question: Query
    mode: SearchModeName = "fusion"
    top_k: int = Field(default=5, ge=1, le=50)


class SearchResult(BaseModel):
    rank: int
    chunk_id: str
    bid_id: str
    file_name: str
    doc_type: str
    page_start: int
    page_end: int
    section: str | None
    kind: str
    text: str
    score: float | None = None


class SearchResponse(BaseModel):
    query: str
    results: list[SearchResult]
    total_count: int
    degraded: bool


class AskResponse(BaseModel):
    bid_id: str
    question: str
    answer: str
    confidence: float
    sources: list[SearchResult]
    question_type: str
    not_found: bool
    degraded: bool


class ExtractionResponse(BaseModel):
    bid_id: str
    status: str
    fields: dict[str, Any]
    validation: dict[str, int]


async def run_pipeline(request: Request, action: Callable[[Pipeline], T]) -> T:
    state = request.app.state
    try:
        return await asyncio.get_running_loop().run_in_executor(state.worker, action, state.pipeline)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ProviderUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _valid_name(name: str, label: str) -> str:
    path = PureWindowsPath(name)
    if (not name or path.name != name or path.is_reserved() or name.endswith((".", " "))
            or name.startswith((".", "~")) or re.search(r'[<>:"/\\|?*\x00-\x1f]', name)):
        raise HTTPException(status_code=422, detail=f"{label} must be a valid name without a folder path.")
    return name


@app.get("/health")
async def health_check(request: Request):
    return {"status": "healthy", "service": "RFP Intelligence Platform",
            "capabilities": request.app.state.pipeline.capabilities()}


@app.get("/bids")
async def list_bids(request: Request):
    return {"bids": await run_pipeline(request, lambda pipeline: pipeline.indexer.list_bids())}


@app.post("/ingest")
async def ingest_documents(body: IngestRequest, request: Request):
    bid_id = _valid_name(body.bid_id, "Bid ID")
    return await run_pipeline(request, lambda pipeline: pipeline.ingest(bid_id, body.folder_path))


@app.post("/index")
async def index_documents(body: IndexRequest, request: Request):
    bid_id = _valid_name(body.bid_id, "Bid ID")
    report = await run_pipeline(request, lambda pipeline: pipeline.index(bid_id, body.force))
    if not report["files_indexed"] and not report["files_unchanged"]:
        detail = report["warnings"][0] if report["warnings"] else "No supported files were found."
        raise HTTPException(status_code=422, detail=detail)
    return report


@app.post("/search", response_model=SearchResponse)
async def search_documents(body: SearchRequest, request: Request):
    result = await run_pipeline(
        request, lambda pipeline: pipeline.search(body.query, body.bid_ids, body.mode, body.top_k),
    )
    scores = ("cross_encoder_score", "rrf_score", "vector_score", "bm25_score")
    return {
        "query": body.query, "degraded": result["degraded"], "total_count": result["total_count"],
        "results": [
            {**row, "rank": rank, "score": next((row[key] for key in scores if key in row), None)}
            for rank, row in enumerate(result["results"], 1)
        ],
    }


@app.post("/ask", response_model=AskResponse)
async def ask_question(body: AskRequest, request: Request):
    answer = await run_pipeline(
        request, lambda pipeline: pipeline.ask(body.bid_id, body.question, body.mode, body.top_k),
    )
    return {
        "bid_id": body.bid_id, "question": body.question, "answer": answer.answer,
        "confidence": answer.confidence, "not_found": answer.not_found, "degraded": answer.degraded,
        "question_type": answer.plan["question_type"],
        "sources": [
            SearchResult(
                rank=rank, chunk_id=source.chunk_id, bid_id=source.bid_id, file_name=source.file_name,
                doc_type=source.doc_type, page_start=source.page, page_end=source.page_end or source.page,
                section=source.section, kind="prose", text=source.text or "",
            )
            for rank, source in enumerate(answer.citations, 1)
        ],
    }


@app.post("/extract/{bid_id}", response_model=ExtractionResponse)
async def extract_fields(bid_id: BidId, request: Request):
    record = await run_pipeline(request, lambda pipeline: pipeline.extract(bid_id))
    return {
        "bid_id": bid_id, "status": "partial" if record.run["errors"] else "completed",
        "fields": record.fields, "validation": record.validation,
    }


@app.get("/documents/{bid_id}")
async def list_documents(bid_id: BidId, request: Request):
    documents = await run_pipeline(request, lambda pipeline: pipeline.documents(bid_id))
    return {"bid_id": bid_id, "documents": documents}


@app.get("/chunks/{bid_id}/{file_name}")
async def get_document_chunks(bid_id: BidId, file_name: str, request: Request):
    chunks = await run_pipeline(request, lambda pipeline: pipeline.chunks(bid_id, file_name))
    return {"bid_id": bid_id, "file_name": file_name, "chunks": [
        {key: value for key, value in chunk.items() if key not in {"embed_text", "file_hash"}}
        for chunk in chunks
    ]}


@app.post("/upload")
async def upload_files(request: Request, bid_id: Annotated[BidId, Form()], files: Annotated[list[UploadFile], File()]):
    bid_id = _valid_name(bid_id, "Bid ID")
    names = [_valid_name(file.filename or "", "File name") for file in files]
    if len({name.casefold() for name in names}) != len(names):
        raise HTTPException(status_code=422, detail="Each upload must have a unique file name.")
    for name in names:
        if Path(name).suffix.lower() not in SUPPORTED_EXTENSIONS:
            raise HTTPException(status_code=422, detail=f"{name}: choose a PDF, HTML, or plain text file.")

    def save(pipeline: Pipeline) -> list[str]:
        folder = pipeline.bid_folder(bid_id)
        folder.mkdir(parents=True, exist_ok=True)
        existing_names = {path.name.casefold(): path.name for path in folder.iterdir() if path.is_file()}
        saved_names = [existing_names.get(name.casefold(), name) for name in names]
        with TemporaryDirectory(prefix=".upload-", dir=folder) as temporary:
            staged = Path(temporary)
            for file, name in zip(files, saved_names, strict=True):
                with (staged / name).open("wb") as out:
                    shutil.copyfileobj(file.file, out)
            for name in saved_names:
                (staged / name).replace(folder / name)
        return saved_names

    return {"bid_id": bid_id, "saved_files": await run_pipeline(request, save)}


if __name__ == "__main__":
    from start_backend import main

    raise SystemExit(main())