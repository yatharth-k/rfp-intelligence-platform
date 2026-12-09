"""Regression coverage for the API's document and retrieval lifecycle."""

from pathlib import Path

import httpx
import numpy as np
import pytest
from fastapi.testclient import TestClient

import api_server
from agents.extraction import GroupExtraction
from agents.state import FieldExtraction
from config.settings import Settings
from core.embeddings import EmbeddingClient
from core.llm import LLMGateway
from pipeline import Pipeline


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    cfg = Settings()
    cfg.STORAGE_DIR = tmp_path / "storage"
    cfg.DATA_DIR = tmp_path / "data"
    cfg.PARSSED_DIR = cfg.STORAGE_DIR / "parsed"
    cfg.OUTPUTS_DIR = tmp_path / "outputs"
    cfg.NVIDIA_API_KEY = cfg.NVIDIA_LLM_KEY = cfg.NVIDIA_EMBED_KEY = cfg.NVIDIA_RERANK_KEY = None
    cfg.EMBED_DIMENSION = 2
    return cfg


def upload(client: TestClient, bid: str, name: str, content: str):
    return client.post("/upload", data={"bid_id": bid}, files={"files": (name, content, "text/plain")})


def test_index_search_and_cite_without_provider(settings, monkeypatch):
    monkeypatch.setattr(api_server, "Pipeline", lambda: Pipeline(settings))
    with TestClient(api_server.app) as client:
        assert client.get("/health").json()["capabilities"]["semantic"] is False
        for bid in ("North", "South"):
            assert upload(client, bid, "RFP #1.txt",
                          "Proposal submission deadline is January 18, 2027.").status_code == 200
            result = client.post("/index", json={"bid_id": bid}).json()
            assert result["files_indexed"] == result["chunks_added"] == 1
            assert result["degraded"]

        north = client.get("/chunks/North/RFP%20%231.txt").json()["chunks"][0]
        south = client.get("/chunks/South/RFP%20%231.txt").json()["chunks"][0]
        assert north["chunk_id"] != south["chunk_id"]
        assert north["embedded"] is False
        documents = client.get("/documents/South").json()["documents"]
        assert documents[0]["page_count"] == documents[0]["chunk_count"] == 1

        answer = client.post("/ask", json={
            "bid_id": "South", "question": "What is the submission deadline?", "mode": "bm25", "top_k": 1,
        }).json()
        assert "January 18, 2027" in answer["answer"]
        assert answer["sources"][0]["chunk_id"] == south["chunk_id"]
        assert answer["sources"][0]["bid_id"] == "South"
        assert client.post("/extract/South").status_code == 503

        assert upload(client, "North", "RFP #1.txt",
                      "Proposal submission deadline is February 4, 2027.").status_code == 200
        assert client.post("/index", json={"bid_id": "North"}).json()["files_indexed"] == 1
        assert client.post("/index", json={"bid_id": "North"}).json()["files_unchanged"] == 1
        search = client.post("/search", json={"query": '"January 18"', "mode": "bm25"}).json()
        assert [hit["bid_id"] for hit in search["results"]] == ["South"]
        assert client.get("/bids").json()["bids"] == [
            {"bid_id": "North", "n_files": 1, "n_chunks": 1, "status": "keyword_only"},
            {"bid_id": "South", "n_files": 1, "n_chunks": 1, "status": "keyword_only"},
        ]


def test_index_vectors_across_bids_and_keep_unrelated_documents(settings, monkeypatch):
    settings.NVIDIA_EMBED_KEY = "fixture-key"
    vectors = {"keyboard": [1.0, 0.0], "warranty": [0.0, 1.0]}

    def provider(url, *, json, **kwargs):
        data = [
            {"index": i, "embedding": next((value for term, value in vectors.items() if term in text), [1.0, 1.0])}
            for i, text in enumerate(json["input"])
        ]
        return httpx.Response(200, json={"data": data[::-1]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", provider)
    monkeypatch.setattr(api_server, "Pipeline", lambda: Pipeline(settings))
    with TestClient(api_server.app) as client:
        for bid, name, text in (
            ("One", "keep.txt", "Five years of warranty coverage."),
            ("One", "replace.txt", "The supplied keyboard is wired."),
            ("Two", "another.txt", "The optional keyboard is wireless."),
        ):
            assert upload(client, bid, name, text).status_code == 200
        for bid in ("One", "Two"):
            assert not client.post("/index", json={"bid_id": bid}).json()["degraded"]
        search = client.post("/search", json={"query": "keyboard", "bid_ids": ["One", "Two"],
                                              "mode": "dense", "top_k": 3}).json()
        assert {hit["bid_id"] for hit in search["results"]} == {"One", "Two"}
        hybrid = client.post("/search", json={"query": "keyboard warranty", "mode": "hybrid"}).json()
        assert hybrid["total_count"] == 3
        assert not hybrid["degraded"]

        upload(client, "One", "replace.txt", "A replacement charger is included.")
        reindexed = client.post("/index", json={"bid_id": "One"}).json()
        assert reindexed["files_indexed"] == 1
        assert reindexed["files_unchanged"] == 1
        old = client.post("/search", json={"query": "keyboard", "mode": "dense", "top_k": 5}).json()
        assert len(old["results"]) == 3
        assert all("wired" not in row["text"] or "wireless" in row["text"] for row in old["results"])
        assert any(row["file_name"] == "keep.txt" for row in old["results"])


def test_batch_embeddings_keep_input_order_and_duplicates(monkeypatch):
    vectors = {"one": [1.0, 0.0], "two": [0.0, 1.0], "three": [-1.0, 0.0]}

    def provider(url, *, json, **kwargs):
        assert json["input_type"] == "passage"
        return httpx.Response(
            200, request=httpx.Request("POST", url),
            json={"data": [{"index": i, "embedding": vectors[t]} for i, t in reversed(list(enumerate(json["input"])))]},
        )

    monkeypatch.setattr(httpx, "post", provider)
    embedding = EmbeddingClient(batch_size=2)
    texts = ["one", "one", "two", "three"]
    np.testing.assert_array_equal(embedding.embed_passages(texts), [vectors[key] for key in texts])
    assert embedding.api_calls == 2
    np.testing.assert_array_equal(embedding.embed_passages(texts), [vectors[key] for key in texts])
    assert embedding.api_calls == 2


def test_extract_uses_configured_fields_and_verifies_sources(settings, monkeypatch):
    settings.NVIDIA_LLM_KEY = "fixture-key"

    async def complete(_gateway, messages, schema, **_kwargs):
        if schema is GroupExtraction and "due_date" in messages[1]["content"]:
            return GroupExtraction(fields=[FieldExtraction(
                name="due_date", status="found", value="January 18, 2027", confidence=0.9,
                evidence_ids=["E1"], quote="Submission deadline is January 18, 2027.",
            )])
        return GroupExtraction(fields=[])

    monkeypatch.setattr(LLMGateway, "acomplete_json", complete)
    monkeypatch.setattr(api_server, "Pipeline", lambda: Pipeline(settings))
    with TestClient(api_server.app) as client:
        upload(client, "Bid", "RFP.txt", "Submission deadline is January 18, 2027.")
        assert client.post("/index", json={"bid_id": "Bid"}).status_code == 200
        extraction = client.post("/extract/Bid").json()
        assert extraction["status"] == "completed"
        assert extraction["fields"]["due_date"]["value"] == "January 18, 2027"
        assert extraction["fields"]["due_date"]["status"] == "partial"
        assert extraction["fields"]["due_date"]["sources"][0]["file_name"] == "RFP.txt"
        assert extraction["fields"]["payment_terms"]["status"] == "not_found"
