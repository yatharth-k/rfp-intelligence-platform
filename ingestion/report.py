"""Parse bid documents and record file-level ingestion results."""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from pathlib import Path

from core.cleaning import clean_document
from ingestion.detect import detect
from schemas import Block, FileReport, IngestionReport, Page, ParsedDocument


SUPPORTED_EXTENSIONS = {".pdf", ".html", ".htm", ".txt"}


def ingest_folder(
    folder: Path,
    *,
    bid_id: str | None = None,
    only_files: list[str] | None = None,
    recursive: bool = False,
    parsed_root: Path = Path("storage/parsed"),
) -> tuple[list[ParsedDocument], IngestionReport]:
    """Parse supported files, preserving source filenames and page numbers."""
    started_at = datetime.now(timezone.utc)
    folder = Path(folder)
    bid_id = bid_id or folder.name
    parsed_dir = parsed_root / bid_id
    parsed_dir.mkdir(parents=True, exist_ok=True)
    entries = folder.rglob("*") if recursive else folder.iterdir()
    files = sorted(
        (p for p in entries if p.is_file() and not p.name.startswith((".", "~"))
         and (only_files is None or p.name in only_files)),
        key=lambda p: (p.name.casefold(), str(p)),
    )
    documents, reports = [], []

    for path in files:
        if path.suffix.lower() not in SUPPORTED_EXTENSIONS:
            reports.append(FileReport(file=path.name, status="skipped", pages=0,
                                      warnings=["Unsupported file type."]))
            continue
        try:
            doc = _parse(path)
            first_page = " ".join(b.text for b in doc.pages[0].blocks) if doc.pages else ""
            metadata = detect(path, first_page)
            doc.bid_id = bid_id
            doc.doc_type = metadata.doc_type
            doc.addendum_number = metadata.addendum_number or doc.addendum_number
            doc.doc_date = metadata.doc_date or doc.doc_date
            doc.title = doc.title or path.stem.replace("_", " ")
            doc = clean_document(doc)
            warnings = list(dict.fromkeys([*metadata.warnings, *doc.warnings]))
            text_chars = sum(len(b.text.strip()) for p in doc.pages for b in p.blocks)
            needs_ocr = sum("needs_ocr" in p.flags for p in doc.pages)
            empty_pages = sum("empty" in p.flags for p in doc.pages)
            if needs_ocr:
                warnings.append(f"{needs_ocr} page(s) need OCR.")
            if text_chars < 30:
                warnings.append("Very little text was extracted.")
            status = "partial" if text_chars < 30 or needs_ocr or empty_pages else "ok"
            try:
                (parsed_dir / f"{path.name}.json").write_text(
                    doc.model_dump_json(indent=2), encoding="utf-8"
                )
            except OSError as exc:
                warnings.append(f"Could not save the parsed document: {exc}")
            documents.append(doc)
            reports.append(FileReport(
                file=path.name, status=status, pages=len(doc.pages),
                tables=sum(len(p.tables) for p in doc.pages), empty_pages=empty_pages,
                needs_ocr_pages=needs_ocr, warnings=warnings,
            ))
        except Exception as exc:
            reports.append(FileReport(file=path.name, status="failed", pages=0, error=str(exc)))

    return documents, IngestionReport(
        bid_id=bid_id, files=reports, started_at=started_at, finished_at=datetime.now(timezone.utc),
        ok_count=sum(f.status == "ok" for f in reports),
        partial_count=sum(f.status == "partial" for f in reports),
        failed_count=sum(f.status == "failed" for f in reports),
        skipped_count=sum(f.status == "skipped" for f in reports),
        warnings=[f"{f.file}: {message}" for f in reports
                  for message in ([f.error] if f.error else f.warnings)],
    )


def _parse(path: Path) -> ParsedDocument:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        from ingestion.parsers.pdf import parse_pdf

        return parse_pdf(path)
    if suffix in {".html", ".htm"}:
        from ingestion.parsers.html import parse_html

        return parse_html(path)

    content = path.read_bytes()
    text = content.decode("utf-8-sig", errors="replace")
    blocks = [Block(kind="paragraph", text=paragraph, page=1)
              for paragraph in text.split("\n\n") if paragraph.strip()]
    return ParsedDocument(
        file_name=path.name, file_hash=hashlib.sha256(content).hexdigest()[:16],
        file_kind="text", doc_type="other",
        pages=[Page(number=1, blocks=blocks, char_count=len(text), flags=[] if blocks else ["empty"])],
    )
