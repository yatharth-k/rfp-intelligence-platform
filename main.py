#!/usr/bin/env python3
"""Index, search, question, and extract RFP documents from the command line."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from config.settings import get_settings
from pipeline import Pipeline, PipelineInUse, ProviderUnavailable
from search.engine import SearchMode


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    modes = ("bm25", "dense", "hybrid", "hybrid_rerank", "vector", "fusion", "rerank")

    index = commands.add_parser("index")
    index.add_argument("folder", nargs="?", type=Path)
    index.add_argument("--path", type=Path)
    index.add_argument("--bid-id", "--bid_id")
    index.add_argument("--force", action="store_true")

    search = commands.add_parser("search")
    search.add_argument("query")
    search.add_argument("--bid-id", "--bid_id", action="append", default=[])

    ask = commands.add_parser("ask")
    ask.add_argument("bid_id")
    ask.add_argument("question")

    for command in (search, ask):
        command.add_argument("--mode", choices=modes, default=SearchMode.FUSION)
        command.add_argument("--top-k", "--top_k", type=int, choices=range(1, 51), default=5)

    extract = commands.add_parser("extract")
    extract.add_argument("bid_id")
    extract.add_argument("--field")

    log = commands.add_parser("qa_log")
    log.add_argument("bid_id", nargs="?")

    args = parser.parse_args()
    if args.command == "qa_log":
        root = get_settings().OUTPUTS_DIR
        previous = root / "qa_log.json"
        recent = root / "qa_log.jsonl"
        entries = json.loads(previous.read_text(encoding="utf-8")) if previous.exists() else []
        if recent.exists():
            entries.extend(json.loads(line) for line in recent.read_text(encoding="utf-8").splitlines() if line)
        matches = [entry for entry in entries if args.bid_id is None or entry.get("bid_id") == args.bid_id]
        print(json.dumps(matches[-20:], indent=2, ensure_ascii=False))
        return

    try:
        pipeline = Pipeline()
    except PipelineInUse as exc:
        parser.exit(1, f"{exc}\n")
    try:
        if args.command == "index":
            folder = args.path or args.folder
            bid_id = args.bid_id or (folder.name if folder else None)
            if not bid_id:
                parser.error("Provide a bid folder or --bid-id.")
            if folder == pipeline.cfg.DATA_DIR and args.bid_id:
                folder = folder / args.bid_id
            elif folder and args.bid_id and (folder / args.bid_id).is_dir():
                folder = folder / args.bid_id
            result = pipeline.index(bid_id, args.force, folder)
        elif args.command == "search":
            result = pipeline.search(args.query, args.bid_id, args.mode, args.top_k)
        elif args.command == "ask":
            result = pipeline.ask(args.bid_id, args.question, args.mode, args.top_k).model_dump()
        else:
            record = pipeline.extract(args.bid_id)
            if args.field and args.field not in record.fields:
                parser.error(f"Unknown field: {args.field}")
            result = record.fields[args.field] if args.field else record.model_dump()
        print(json.dumps(result, indent=2, ensure_ascii=False))
    except (OSError, ValueError, ProviderUnavailable) as exc:
        parser.exit(1, f"{exc}\n")
    finally:
        pipeline.close()


if __name__ == "__main__":
    main()
