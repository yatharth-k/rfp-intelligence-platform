"""Verify that extracted fields have traceable support in retrieved passages."""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass

from agents.state import BidState
from schemas import FieldResult, FieldSpec


@dataclass
class CheckResult:
    name: str
    passed: bool
    detail: str


def _normalize_text(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def _l1_checks(field_result: FieldResult, evidence: dict) -> list[CheckResult]:
    if field_result.value is None:
        return []
    checks = []
    has_citations = bool(field_result.evidence)
    checks.append(CheckResult("sources", has_citations, "No matching source passage was cited."))
    for index, source in enumerate(field_result.evidence):
        resolved = evidence.get(source.chunk_id)
        quote = _normalize_text(source.quote or "")
        is_resolved = resolved is not None and source.bid_id == resolved.get("bid_id")
        has_quote = (index > 0 and not quote) or bool(quote and resolved and quote in _normalize_text(resolved["text"]))
        checks.append(CheckResult(
            "quote", is_resolved and has_quote,
            "A quote could not be verified against its source.",
        ))
    return checks


def validate_fields(state: BidState, field_specs: list[FieldSpec] | None = None) -> BidState:
    specs = {spec.name: spec for spec in field_specs or []}
    verdicts = {}
    validated = {}
    for name, draft in state.get("draft_fields", {}).items():
        field = FieldResult.model_validate(draft)
        evidence = {row["chunk_id"]: row for row in state.get("evidence", {}).get(name, [])}
        checks = _l1_checks(field, evidence)
        notes = [check.detail for check in checks if not check.passed]
        spec = specs.get(name)
        if field.value is None:
            field.status = "failed" if field.status == "failed" else "not_found"
            field.confidence = 0
        elif notes:
            field.status = "failed"
            field.confidence = 0
            field.value = None
            field.evidence = []
        elif spec:
            if len({ref.chunk_id for ref in field.evidence}) < spec.evidence_required:
                notes.append(f"The field needs {spec.evidence_required} supporting passages.")
            pattern = spec.format_pattern
            if pattern and not re.fullmatch(pattern.strip(), str(field.value), flags=re.IGNORECASE):
                notes.append("The value differs from the expected format.")
            if notes:
                field.status = "partial"
                field.confidence = min(field.confidence, 0.6)
        field.validation_passed = field.status == "found"
        field.validation_notes = " ".join(notes) or None
        verdict = {"found": "pass", "not_found": "not_found"}.get(field.status, "fail")
        verdicts[name] = {"status": field.status, "verdict": verdict, "feedback": field.validation_notes}
        validated[name] = field.model_dump()
    state["validation"] = verdicts
    state["reconciled_fields"] = validated
    return state


def build_validation_report(state: BidState) -> dict[str, int]:
    counts = Counter(verdict["verdict"] for verdict in state.get("validation", {}).values())
    return {"passed": counts["pass"], "failed": counts["fail"], "not_found": counts["not_found"]}


def build_feedback_for_orchestrator(state: BidState) -> dict[str, str]:
    return {name: field["feedback"] for name, field in state.get("validation", {}).items()
            if field.get("feedback")}
