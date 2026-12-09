"""Turn parsed pages into bounded, citable text passages."""

from __future__ import annotations

import hashlib
import re

from schemas import Chunk, ParsedDocument, Table


def estimate_tokens(text: str) -> int:
    return int(len(text.split()) * 1.3)


def make_context_prefix(chunk_meta: dict) -> str:
    parts = [chunk_meta.get(key) for key in ("bid_id", "file_name", "doc_type")]
    if chunk_meta.get("page_start"):
        parts.append(f"p.{chunk_meta['page_start']}")
    if chunk_meta.get("section"):
        parts.append(f"Section: {chunk_meta['section']}")
    return "[" + " | ".join(part for part in parts if part) + "]"


def _table_lines(table: Table) -> list[str]:
    if not table.rows:
        return []
    lines = [table.caption] if table.caption else []
    for row in table.rows:
        pairs = [
            f"{table.header[i]}: {cell}" if i < len(table.header) and table.header[i] else cell
            for i, cell in enumerate(row) if cell.strip()
        ]
        if pairs:
            lines.append(" | ".join(pairs))
    return lines


def _segments(text: str, word_limit: int) -> list[list[str]]:
    segments = []
    for sentence in re.split(r"\n+|(?<=[.!?])\s+(?=[A-Z])", text):
        words = sentence.split()
        segments.extend(words[start:start + word_limit] for start in range(0, len(words), word_limit))
    return segments


def chunk_document(doc: ParsedDocument, cfg: dict) -> list[Chunk]:
    """Keep page numbers and reading order, including short clauses and table rows."""
    max_tokens = max(1, cfg.get("chunk_max_tokens", 700))
    target = max(1, int(min(max_tokens, cfg.get("chunk_target_tokens", 450)) / 1.3))
    table_limit = max(1, int(min(max_tokens, cfg.get("table_max_tokens", 700)) / 1.3))
    overlap_ratio = min(0.3, max(0, cfg.get("chunk_overlap_ratio", 0.15)))
    chunks = []
    section = None

    for page in doc.pages:
        parts: list[list[str]] = []
        word_count = 0
        kind = "addendum" if doc.addendum_number is not None else "prose"

        def flush() -> None:
            if not parts:
                return
            text = "\n".join(" ".join(segment) for segment in parts)
            ordinal = len(chunks) + 1
            identity = repr((doc.bid_id, doc.file_name, doc.file_hash, page.number, ordinal, text))
            chunk = Chunk(
                chunk_id=hashlib.sha256(identity.encode("utf-8")).hexdigest()[:32], text=text,
                bid_id=doc.bid_id, file_name=doc.file_name, file_hash=doc.file_hash,
                doc_type=doc.doc_type, addendum_number=doc.addendum_number, section=section,
                kind=kind, page_start=page.number, page_end=page.number,
                token_count=max(1, estimate_tokens(text)), ordinal=ordinal,
            )
            chunk.embed_text = f"{make_context_prefix(chunk.model_dump())}\n{text}"
            chunks.append(chunk)

        blocks = [(block.kind, block.text) for block in page.blocks]
        blocks.extend(("table", "\n".join(_table_lines(table))) for table in page.tables)
        for block_kind, text in blocks:
            if not text.strip():
                continue
            next_kind = "table" if block_kind in {"table", "key_value"} else (
                "addendum" if doc.addendum_number is not None else "prose"
            )
            if block_kind == "heading" or next_kind != kind:
                flush()
                parts.clear()
                word_count = 0
                kind = next_kind
                if block_kind == "heading":
                    section = " ".join(text.split())[:100]
            limit = table_limit if kind == "table" else target
            for words in _segments(text, limit):
                if word_count + len(words) > limit:
                    flush()
                    overlap = min(int(limit * overlap_ratio), limit - len(words))
                    tail = parts[-1][-overlap:] if overlap and parts and kind != "table" else []
                    parts = [tail] if tail else []
                    word_count = len(tail)
                parts.append(words)
                word_count += len(words)
        flush()
    return chunks
