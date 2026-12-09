#!/usr/bin/env python3
"""Start the local API and publish its selected port for Vite."""

import argparse
import os
import socket
from pathlib import Path

import uvicorn

PROJECT_DIR = Path(__file__).resolve().parent
DEFAULT_PORT = 8000
ALTERNATE_PORTS = (8001, 8002, 8003, 8080, 8081)


def find_available_port(host: str, ports: tuple[int, ...]) -> int:
    for port in ports:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            try:
                probe.bind((host, port))
            except OSError:
                continue
            return probe.getsockname()[1]
    raise OSError(f"No available backend port in {ports}.")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, help="Port to bind. Defaults to the first available port starting at 8000.")
    parser.add_argument("--host", default="127.0.0.1")
    args = parser.parse_args()
    os.chdir(PROJECT_DIR)
    try:
        port = find_available_port(args.host, (args.port,) if args.port is not None else (DEFAULT_PORT, *ALTERNATE_PORTS))
    except OSError as exc:
        parser.exit(1, f"{exc}\n")
    port_file = PROJECT_DIR / ".backend_port"
    port_file.write_text(str(port), encoding="utf-8")
    uvicorn.run("api_server:app", host=args.host, port=port)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
