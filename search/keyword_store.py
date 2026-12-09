"""SQLite storage for keyword retrieval and per-document index state."""

from __future__ import annotations

import re
import sqlite3
from pathlib import Path
from typing import Any

from schemas import Chunk


class FTS5SearchError(Exception):
    """Raised when FTS5 query construction fails."""


class KeywordStore:
    STOP_WORDS = set(
        "what when where who why how which the a an and or but if then else in on at "
        "to for of with by from is are was were be been being have has had do does "
        "did will would could should may might this that these those it its they their "
        "them you your we our us i me my mine".split()
    )

    def __init__(self, db_path: Path):
        self.db_path = db_path
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        self._ensure_schema()

    def _ensure_schema(self) -> None:
        self._conn.executescript("""
            CREATE TABLE IF NOT EXISTS chunks (
                chunk_id TEXT PRIMARY KEY, bid_id TEXT NOT NULL, file_name TEXT NOT NULL,
                file_hash TEXT NOT NULL, doc_type TEXT NOT NULL, addendum_number TEXT,
                page_start INTEGER NOT NULL, page_end INTEGER NOT NULL, section TEXT,
                kind TEXT NOT NULL, text TEXT NOT NULL, embed_text TEXT,
                embedded INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS chunks_by_document ON chunks(bid_id, file_name);
            CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
                chunk_id, bid_id, file_name, file_hash, doc_type, addendum_number,
                page_start, page_end, section, kind, text, embedded,
                content=chunks, content_rowid=rowid
            );
        """)
        if self._conn.execute("PRAGMA user_version").fetchone()[0] >= 1:
            return

        # Existing databases used ordinary DELETE for external-content FTS rows.
        # Install the correct triggers and rebuild postings from authoritative chunks.
        columns = (
            "chunk_id, bid_id, file_name, file_hash, doc_type, addendum_number, "
            "page_start, page_end, section, kind, text, embedded"
        )
        old_values = ", ".join(f"old.{col}" for col in columns.split(", "))
        new_values = ", ".join(f"new.{col}" for col in columns.split(", "))
        delete_postings = f"""
            INSERT INTO chunks_fts(chunks_fts, rowid, {columns})
            VALUES ('delete', old.rowid, {old_values});
        """
        insert_postings = f"""
            INSERT INTO chunks_fts(rowid, {columns}) VALUES (new.rowid, {new_values});
        """
        self._conn.executescript(f"""
            BEGIN;
            DROP TRIGGER IF EXISTS chunks_fts_insert;
            DROP TRIGGER IF EXISTS chunks_fts_delete;
            DROP TRIGGER IF EXISTS chunks_fts_update;
            CREATE TRIGGER chunks_fts_insert AFTER INSERT ON chunks BEGIN
                {insert_postings}
            END;
            CREATE TRIGGER chunks_fts_delete AFTER DELETE ON chunks BEGIN
                {delete_postings}
            END;
            CREATE TRIGGER chunks_fts_update AFTER UPDATE ON chunks BEGIN
                {delete_postings}
                {insert_postings}
            END;
            INSERT INTO chunks_fts(chunks_fts) VALUES ('rebuild');
            PRAGMA user_version = 1;
            COMMIT;
        """)

    def add_chunk(self, chunk: Chunk) -> None:
        self.add_chunks([chunk])

    def add_chunks(self, chunks: list[Chunk]) -> None:
        with self._conn:
            self._write_chunks(chunks)

    def replace_document(self, bid_id: str, file_name: str, chunks: list[Chunk]) -> None:
        with self._conn:
            self._conn.execute(
                "DELETE FROM chunks WHERE bid_id = ? AND file_name = ?", (bid_id, file_name)
            )
            self._write_chunks(chunks)

    def _write_chunks(self, chunks: list[Chunk]) -> None:
        self._conn.executemany(
            """
            INSERT INTO chunks (
                chunk_id, bid_id, file_name, file_hash, doc_type, addendum_number,
                page_start, page_end, section, kind, text, embed_text, embedded
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(chunk_id) DO UPDATE SET
                bid_id=excluded.bid_id, file_name=excluded.file_name, file_hash=excluded.file_hash,
                doc_type=excluded.doc_type, addendum_number=excluded.addendum_number,
                page_start=excluded.page_start, page_end=excluded.page_end,
                section=excluded.section, kind=excluded.kind, text=excluded.text,
                embed_text=excluded.embed_text, embedded=excluded.embedded
            """,
            [(c.chunk_id, c.bid_id, c.file_name, c.file_hash, c.doc_type, c.addendum_number,
              c.page_start, c.page_end, c.section, c.kind, c.text, c.embed_text, c.embedded)
             for c in chunks],
        )

    @staticmethod
    def _filters(filters: dict[str, Any] | None) -> tuple[list[str], list[Any]]:
        filters = filters or {}
        clauses, params = [], []
        for key, column in (
            ("bid_ids", "bid_id"), ("doc_types", "doc_type"),
            ("file_names", "file_name"), ("addendum_numbers", "addendum_number"),
        ):
            values = filters.get(key)
            if values:
                placeholders = ", ".join("?" for _ in values)
                clauses.append(f"c.{column} IN ({placeholders})")
                params.extend(values)
        if filters.get("min_addendum_number") is not None:
            clauses.append("CAST(c.addendum_number AS INTEGER) >= ?")
            params.append(filters["min_addendum_number"])
        return clauses, params

    @staticmethod
    def _as_chunk(row: sqlite3.Row) -> dict[str, Any]:
        chunk = dict(row)
        chunk["embedded"] = bool(chunk["embedded"])
        chunk["addendum_number"] = int(chunk["addendum_number"]) if chunk["addendum_number"] else None
        return chunk

    def list_chunks(self, filters: dict[str, Any] | None = None, limit: int = -1) -> list[dict]:
        clauses, params = self._filters(filters)
        where = " AND ".join(clauses) if clauses else "1"
        rows = self._conn.execute(
            f"""SELECT c.* FROM chunks AS c WHERE {where}
                ORDER BY c.file_name COLLATE NOCASE, c.page_start, c.rowid LIMIT ?""",
            [*params, limit],
        )
        return [self._as_chunk(row) for row in rows]

    def list_documents(self, bid_id: str) -> list[dict]:
        rows = self._conn.execute(
            """
            SELECT file_name, MIN(doc_type) AS doc_type,
                   CAST(MAX(addendum_number) AS INTEGER) AS addendum_number,
                   COUNT(*) AS chunk_count, MAX(page_end) AS page_count
            FROM chunks WHERE bid_id = ? GROUP BY file_name ORDER BY file_name COLLATE NOCASE
            """,
            (bid_id,),
        )
        return [dict(row) for row in rows]

    def search(self, query: str, filters: dict[str, Any] | None = None, limit: int = 100) -> list[dict]:
        if query.strip() == "*":
            return self.list_chunks(filters, limit)
        expression = self._build_fts_query(query)
        if not expression:
            return []
        clauses, params = self._filters(filters)
        where = " AND ".join(["chunks_fts MATCH ?", *clauses])
        rows = self._conn.execute(
            f"""
            SELECT c.*, chunks_fts.rank AS rank_score FROM chunks_fts
            JOIN chunks AS c ON c.rowid = chunks_fts.rowid
            WHERE {where} ORDER BY rank_score, c.rowid LIMIT ?
            """,
            [expression, *params, limit],
        )
        return [self._as_chunk(row) for row in rows]

    def _build_fts_query(self, query: str) -> str:
        phrases = re.findall(r'"([^"]+)"|\b(addendum\s+(?:no\.?\s+)?\d+)\b|([^\W_]+)',
                             query, flags=re.IGNORECASE)
        terms = [phrase or addendum or word for phrase, addendum, word in phrases]
        useful_terms = [term for term in terms if term.casefold() not in self.STOP_WORDS]
        # SQLite accepts quoted literal tokens, including queries with operator characters.
        return " OR ".join(f'"{term}"' for term in dict.fromkeys(useful_terms or terms))

    def get_chunk(self, chunk_id: str) -> dict | None:
        row = self._conn.execute("SELECT * FROM chunks WHERE chunk_id = ?", (chunk_id,)).fetchone()
        return self._as_chunk(row) if row is not None else None

    def delete_by_file_hash(self, file_hash: str) -> int:
        with self._conn:
            return self._conn.execute("DELETE FROM chunks WHERE file_hash = ?", (file_hash,)).rowcount

    def delete_by_bid_id(self, bid_id: str) -> int:
        with self._conn:
            return self._conn.execute("DELETE FROM chunks WHERE bid_id = ?", (bid_id,)).rowcount

    def close(self) -> None:
        self._conn.close()


class FileRegistry:
    """Tracks the current content and indexing status for each bid document."""

    INDEX_VERSION = 1

    def __init__(self, db_path: Path):
        self.db_path = db_path
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode=WAL")
        existing_columns = {
            row["name"] for row in self._conn.execute("PRAGMA table_info(file_registry)")
        }
        schema = """
            CREATE TABLE IF NOT EXISTS file_registry (
                file_hash TEXT NOT NULL, bid_id TEXT NOT NULL, file_name TEXT NOT NULL,
                rel_path TEXT NOT NULL, doc_type TEXT NOT NULL, addendum_number TEXT,
                n_chunks INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending',
                embed_model TEXT, indexed_at TEXT, page_count INTEGER NOT NULL DEFAULT 0,
                index_version INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (bid_id, file_name)
            )
        """
        with self._conn:
            self._conn.execute("BEGIN")
            if existing_columns and "index_version" not in existing_columns:
                self._conn.execute("ALTER TABLE file_registry RENAME TO legacy_file_registry")
                self._conn.execute(schema)
                self._conn.execute("""
                    INSERT OR IGNORE INTO file_registry (
                        file_hash, bid_id, file_name, rel_path, doc_type, addendum_number,
                        n_chunks, status, embed_model, indexed_at
                    )
                    SELECT file_hash, bid_id, file_name, rel_path, doc_type, addendum_number,
                           n_chunks, status, embed_model, indexed_at
                    FROM legacy_file_registry ORDER BY indexed_at DESC, rowid DESC
                """)
                self._conn.execute("DROP TABLE legacy_file_registry")
            else:
                self._conn.execute(schema)

    def is_indexed(self, file_hash: str, embed_model: str) -> bool:
        return self._conn.execute(
            """SELECT 1 FROM file_registry WHERE file_hash = ? AND embed_model = ?
               AND index_version = ? AND status IN ('indexed', 'ok') LIMIT 1""",
            (file_hash, embed_model, self.INDEX_VERSION),
        ).fetchone() is not None

    def update_file_record(
        self, file_hash: str, bid_id: str, file_name: str, rel_path: str, doc_type: str,
        addendum_number: int | str | None, n_chunks: int, status: str,
        embed_model: str, page_count: int = 0,
    ) -> None:
        with self._conn:
            self._conn.execute(
                """INSERT OR REPLACE INTO file_registry (
                    file_hash, bid_id, file_name, rel_path, doc_type, addendum_number, n_chunks,
                    status, embed_model, page_count, index_version, indexed_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))""",
                (file_hash, bid_id, file_name, rel_path, doc_type, addendum_number, n_chunks,
                 status, embed_model, page_count, self.INDEX_VERSION),
            )

    def get_file_record(self, file_hash: str) -> dict | None:
        row = self._conn.execute(
            "SELECT * FROM file_registry WHERE file_hash = ? ORDER BY indexed_at DESC LIMIT 1",
            (file_hash,),
        ).fetchone()
        return dict(row) if row is not None else None

    def get_document(self, bid_id: str, file_name: str) -> dict | None:
        row = self._conn.execute(
            "SELECT * FROM file_registry WHERE bid_id = ? AND file_name = ?", (bid_id, file_name),
        ).fetchone()
        return dict(row) if row is not None else None

    def list_bids(self) -> list[dict]:
        rows = self._conn.execute(
            """
            SELECT bid_id, COUNT(*) AS n_files, SUM(n_chunks) AS n_chunks,
                   CASE
                       WHEN MIN(index_version) < ? THEN 'needs_reindex'
                       WHEN SUM(status = 'keyword_only') > 0 THEN 'keyword_only'
                       ELSE 'indexed'
                   END AS status
            FROM file_registry WHERE n_chunks > 0 GROUP BY bid_id ORDER BY bid_id COLLATE NOCASE
            """,
            (self.INDEX_VERSION,),
        )
        return [dict(row) for row in rows]

    def delete_bid(self, bid_id: str) -> None:
        with self._conn:
            self._conn.execute("DELETE FROM file_registry WHERE bid_id = ?", (bid_id,))

    def close(self) -> None:
        self._conn.close()
