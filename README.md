# RFP Intelligence Platform

RFP Intelligence is a local workspace for reviewing requests for proposals. Upload bid documents, search for relevant clauses, ask questions with page-level citations, and extract fields such as submission dates and payment terms.

## Quick start

Use Python 3.12 and Node.js 20 or later. Open two PowerShell windows at the repository root.

### 1. Start the backend

Set up the virtual environment once per checkout.

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r .\requirements.txt
```

Start FastAPI.

```powershell
.\.venv\Scripts\python.exe .\start_backend.py
```

The backend prints its URL and writes the chosen port to `.backend_port`. It uses port 8000 when available. Open `/docs` on the backend URL for interactive API documentation.

### 2. Start the frontend

Once the backend is ready, run these commands in the second window.

```powershell
Set-Location .\frontend
npm.cmd ci
npm.cmd run dev
```

Run `npm.cmd ci` during setup or after the lockfile changes. Vite prints the UI URL, which defaults to http://localhost:3000. On macOS and Linux, use `python3.12` to create the virtual environment, `.venv/bin/python` to run Python commands, and `npm` instead of `npm.cmd`.

## Work with a bid

1. Open **Ingest** and choose a bid ID. Upload PDF, HTML, or plain text files and select **Upload and index**. For files already in `data/<bid_id>/`, choose **Index existing folder**.
2. Open **Documents** to inspect indexed passages by file and page. The **Reindex bid** action opens Ingest with the bid selected.
3. Use **Search** to find clauses across one or more bids. Use **Ask** for a bid-specific answer with links to its cited passages.
4. Use **Extraction** to review structured fields defined in `fields.yaml`. A configured language model is required.

The dashboard shows index status and document counts. When a bid is marked **Refresh needed**, use **Documents → Reindex bid** to rebuild its index. Image-only PDFs need OCR before their text can be indexed.

## Model configuration

Keyword indexing, keyword search, and cited answer excerpts work with the default setup. To enable semantic search, reranking, model-generated answers, and field extraction, set your NVIDIA key in the repository root’s `.env` file and restart the backend.

```dotenv
NVIDIA_API_KEY=your_nvidia_api_key
```

| Setting | Purpose |
| --- | --- |
| `NVIDIA_LLM_KEY`, `NVIDIA_EMBED_KEY`, `NVIDIA_RERANK_KEY` | Optional service-specific keys that take precedence over `NVIDIA_API_KEY` |
| `NVIDIA_BASE_URL`, `RERANK_URL` | Override the chat and embeddings base URL or the reranking endpoint |
| `LLM_MODEL`, `EMBED_MODEL`, `RERANK_MODEL` | Override the configured models |
| `EMBED_DIMENSION` | Expected embedding size. Set this to match `EMBED_MODEL` when changing models. |

| Search mode | Behavior |
| --- | --- |
| `bm25` | Match keywords and phrases with SQLite FTS5 |
| `dense` | Match by semantic similarity with Qdrant |
| `hybrid` | Combine keyword and semantic rankings with reciprocal rank fusion |
| `hybrid_rerank` | Rerank the hybrid candidates with the configured reranking model |

Hybrid search can return keyword results when semantic retrieval is unavailable. The UI identifies reduced search coverage and shows **Keyword only** for bids indexed without embeddings.

## Command line

Run these examples from the repository root. Stop the backend before using the CLI to index, search, ask questions, or extract fields. These commands need exclusive access to the local index.

```powershell
.\.venv\Scripts\python.exe .\main.py index .\data\Bid1
.\.venv\Scripts\python.exe .\main.py search "submission deadline" --bid-id Bid1 --mode bm25 --top-k 5
.\.venv\Scripts\python.exe .\main.py ask Bid1 "What is the submission deadline?" --mode bm25
.\.venv\Scripts\python.exe .\main.py extract Bid1
.\.venv\Scripts\python.exe .\main.py qa_log Bid1
```

Pass `--force` to `index` to rebuild unchanged documents. The `extract` command uses the configured language model.

## API

Vite proxies frontend requests under `/api` to FastAPI. When calling FastAPI directly, use the backend URL and the routes below.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/health` | Check the API and its configured capabilities |
| GET | `/bids` | List indexed bids and their counts |
| POST | `/upload` | Upload multipart fields `bid_id` and `files` |
| POST | `/ingest` | Parse a folder specified by `bid_id` and `folder_path` and return an ingestion report |
| POST | `/index` | Index a bid with the optional `force` flag |
| POST | `/search` | Search indexed passages using `query`, optional `bid_ids`, `mode`, and `top_k` |
| POST | `/ask` | Answer a `question` about one `bid_id` |
| POST | `/extract/{bid_id}` | Extract and validate structured fields |
| GET | `/documents/{bid_id}` | List the indexed documents for a bid |
| GET | `/chunks/{bid_id}/{file_name}` | Read the indexed passages for a document |

Use the port recorded by the running backend to check connectivity and search an indexed bid.

```powershell
$rfpPort = (Get-Content .\.backend_port -Raw).Trim()
$rfpApi = "http://127.0.0.1:$rfpPort"
Invoke-RestMethod "$rfpApi/health"
$rfpQuery = @{ query = 'submission deadline'; bid_ids = @('Bid1'); mode = 'bm25'; top_k = 5 }
Invoke-RestMethod "$rfpApi/search" -Method Post -ContentType 'application/json' -Body ($rfpQuery | ConvertTo-Json)
```

Restart Vite after a backend port change. Set `VITE_API_PROXY_TARGET` to override the Vite proxy or `VITE_API_BASE_URL` at build time to point the frontend at a different API base URL.

## Architecture

```mermaid
flowchart LR
    A[Bid documents] --> B[Parse and clean]
    B --> C[Page-level chunks]
    C --> D[(SQLite FTS5)]
    C --> E[Optional embeddings]
    E --> F[(Embedded Qdrant)]
    D --> G[Bid-scoped retrieval]
    F --> G
    G --> H[Search, cited answers, and field extraction]
```

| Path | Purpose |
| --- | --- |
| `ingestion/` | Document detection, parsing, and ingestion reports |
| `search/` | Chunking, indexing, retrieval, and the local stores |
| `agents/` | Retrieval, question answering, extraction, validation, and run state |
| `api_server.py`, `pipeline.py`, `main.py` | FastAPI routes, shared pipeline, and CLI |
| `frontend/` | React and TypeScript workspace |
| `data/<bid_id>/` | Original documents for each bid |
| `storage/` | Keyword index, file registry, local vectors, and parsed document records |
| `outputs/qa_log.jsonl` | Recorded questions, answers, and citations |

## Tests and builds

Run the backend tests from the repository root.

```powershell
.\.venv\Scripts\python.exe -m pytest
```

Run the browser tests from `frontend/`. Install the Playwright Chromium browser once.

```powershell
npx.cmd playwright install chromium
npm.cmd run test:playwright
npm.cmd run build
npm.cmd run preview
```

Keep the backend running to use live data in the frontend preview.

## License

[MIT License](LICENSE)
