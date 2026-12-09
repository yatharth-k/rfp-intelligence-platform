"""Coordinate the retrieval, extraction, and answer agents."""

from __future__ import annotations

import asyncio

from agents.extraction import run_full_extraction
from agents.qa import answer_question, build_final_record
from agents.state import BidState
from core.llm import LLMGateway
from search.engine import SearchEngine, SearchMode


class Orchestrator:
    def __init__(
        self, search_engine: SearchEngine, *, llm_gateway: LLMGateway | None = None,
        max_retries_per_field: int = 2, max_llm_calls_per_run: int = 150,
        llm_concurrency: int = 3, node_timeout_s: int = 60,
    ):
        self.search_engine = search_engine
        self.llm_gateway = llm_gateway

    def run_extract(self, state: BidState) -> BidState:
        if self.llm_gateway is None:
            raise ValueError("Configure an LLM provider to extract structured fields.")
        state = asyncio.run(run_full_extraction(
            state, llm_gateway=self.llm_gateway, search_engine=self.search_engine
        ))
        state["final_output"] = build_final_record(state).model_dump()
        return state

    def run_ask(self, state: BidState, *, mode: str = SearchMode.FUSION, top_k: int | None = None) -> BidState:
        answer = asyncio.run(answer_question(
            state["question"], state=state, search_engine=self.search_engine,
            llm_gateway=self.llm_gateway, mode=mode, top_k=top_k,
        ))
        state["answer"] = answer.model_dump()
        return state
