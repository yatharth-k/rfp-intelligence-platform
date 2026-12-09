# RFP Intelligence Platform

RFP Intelligence is a local workspace for reviewing requests for proposals. Upload bid documents, search for relevant clauses, ask questions with page-level citations, and extract fields such as submission dates and payment terms.

<<<<<<< HEAD
## Quick start
=======
## Table of Contents
- [Features](#features)
- [Architecture](#architecture)
- [Quick Start](#quick-start)
- [Installation](#installation)
- [Frontend (Web UI)](#frontend-web-ui)
- [Running the Pipeline](#running-the-pipeline)
- [API Endpoints](#api-endpoints)
- [Design Decisions](#design-decisions)
- [Known Limitations and Assumptions](#known-limitations-and-assumptions)
- [Deliverables](#deliverables)
- [Contributing](#contributing)
- [License](#license)
>>>>>>> cc5713c822699d0bb6bcb5943f8319d87a5dde1d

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

<<<<<<< HEAD
Keep the backend running to use live data in the frontend preview.
=======
### Start Backend Server
```bash
cd RFP_intelligence
python start_backend.py
# API runs at http://localhost:8000
# API docs at http://localhost:8000/docs
```

## Installation

### Python Dependencies
```bash
pip install -r requirements.txt
```

Key dependencies:
- `fastapi`, `uvicorn` - API server
- `qdrant-client` - Vector database
- `pymupdf`, `pdfplumber` - PDF parsing
- `lxml`, `beautifulsoup4` - HTML parsing
- `sentence-transformers` - Embeddings (via NVIDIA API)
- `pydantic`, `pydantic-settings` - Configuration
- `typer` - CLI commands
- `pytest` - Testing

### Frontend Dependencies
```bash
cd frontend && npm install
```

Key dependencies:
- `react`, `react-dom`, `react-router-dom` - UI framework
- `axios` - API client
- `lucide-react` - Icons
- `vite` - Build tool

## Running the Pipeline

## Frontend (Web UI)

The React frontend provides:
- **Dashboard** - Overview of bids and indexing status
- **Ingest** - Upload and index documents
- **Search** - Search across documents with mode selection
- **Ask** - Natural language Q&A with citations
- **Documents** - Browse indexed documents and chunks
- **Extraction** - View extracted fields and validation

```bash
cd frontend
npm run dev      # Development server at http://localhost:3000
npm run build    # Production build
npm run preview  # Preview production build
```

The frontend proxies API calls to `http://localhost:8000` via Vite proxy.

### 1. Ingest Documents
```bash
# Via CLI
python main.py index --path "data" --bid_id "Bid1"

# Via API
curl -X POST http://localhost:8000/ingest \
  -H "Content-Type: application/json" \
  -d '{"bid_id": "Bid1", "folder_path": "data/Bid1"}'
```

### 2. Index Documents (Generate Embeddings)
```bash
# Via CLI
python main.py index --bid_id "Bid1" --force

# Via API
curl -X POST http://localhost:8000/index \
  -H "Content-Type: application/json" \
  -d '{"bid_id": "Bid1", "force": true}'
```

### 3. Search Documents
```bash
# Via CLI
python main.py search "bid submission deadline" --bid_id "Bid1" --mode hybrid_rerank --top_k 5

# Via API
curl -X POST http://localhost:8000/search \
  -H "Content-Type: application/json" \
  -d '{"query": "bid submission deadline", "bid_ids": ["Bid1"], "top_k": 5, "mode": "hybrid_rerank"}'
```

### 4. Ask Questions (Q&A)
```bash
# Via CLI
python main.py ask Bid1 "What is the bid submission deadline?"

# Via API
curl -X POST http://localhost:8000/ask \
  -H "Content-Type: application/json" \
  -d '{"bid_id": "Bid1", "question": "What is the bid submission deadline?", "top_k": 5, "mode": "hybrid_rerank"}'
```

### 5. Extract Fields
```bash
# Via CLI
python main.py extract Bid1

# Via API
curl -X POST http://localhost:8000/extract/Bid1
```

### 6. View Q&A Log
```bash
python main.py qa_log
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Health check |
| `/bids` | GET | List all indexed bids |
| `/ingest` | POST | Ingest documents from folder |
| `/index` | POST | Index documents (generate embeddings) |
| `/search` | POST | Search documents |
| `/ask` | POST | Ask question about a bid |
| `/extract/{bid_id}` | POST | Extract fields from bid |
| `/documents/{bid_id}` | GET | List documents for a bid |
| `/chunks/{bid_id}/{file_name}` | GET | Get chunks for a document |
| `/upload` | POST | Upload files to bid folder |

### Search Modes
- `bm25` - Keyword-only search (BM25)
- `dense` - Semantic-only search (vector)
- `hybrid` - BM25 + Vector with RRF fusion
- `hybrid_rerank` - Hybrid + cross-encoder reranking (recommended)

## Design Decisions

### Chunking Strategy
- **Section-aware chunking**: Preserves document structure (sections, addenda)
- **Addendum detection**: Special handling for "Addendum N" documents
- **Token counting**: Uses tiktoken for accurate token estimates
- **Overlap**: 100-token overlap between chunks for context continuity
- **Size limits**: 512 tokens max per chunk, 50 tokens minimum

### Embedding Model
- **Model**: `nvidia/nv-embedqa-e5-v5` (via NVIDIA API)
- **Asymmetric embeddings**: `input_type="passage"` for documents, `input_type="query"` for queries
- **Dimension**: 2048
- **Batch size**: 32 for efficient API usage

### Retrieval Strategy
1. **BM25 (FTS5)**: SQLite FTS5 with custom tokenizer (`tokenchars='_-'`) for keyword search
2. **Vector (Qdrant)**: HNSW index with cosine similarity for semantic search
3. **RRF Fusion**: Reciprocal Rank Fusion (k=60) combines BM25 and vector results
4. **Reranking**: Cross-encoder reranking for top-k fused results

### Agent Framework
- **Question Classification**: Rule-based classifier (single-fact, list, comparison, summary)
- **Retrieval Agent**: Query rewriting + hybrid search + reranking
- **QA Agents**: Specialized agents per question type
- **Citation Format**: Structured citations with chunk_id, file_name, page, quote

### Vector Store
- **Qdrant**: Local embedded mode (no separate server needed)
- **Payload**: chunk_id, file_name, doc_type, addendum_number, page_range, section, text
- **Filtering**: Bid-level filtering via payload

## Known Limitations and Assumptions

### Known Limitations

1. **Agent Layer Tests Incomplete**
   - Core/ingestion/search layers fully tested (23+ passing)

2. **PDF Parsing Edge Cases**
   - Complex tables may not extract perfectly
   - Scanned/image-only PDFs require OCR (not implemented)
   - Multi-column layouts may have reading order issues

3. **Scale Limitations**
   - Qdrant embedded mode suitable for ≤100K vectors
   - For production scale, use Qdrant cluster mode
   - FTS5 performance degrades beyond ~1M chunks

4. **Embedding API Dependency**
   - Requires NVIDIA API key (or compatible endpoint)
   - No local embedding fallback implemented
   - Rate limiting handled but may cause delays

5. **Cross-Encoder Reranking**
   - Uses NVIDIA rerank API (additional latency ~200-500ms)
   - Can be disabled via `mode=hybrid` for faster results

6. **Frontend Limitations**
   - No authentication/authorization implemented
   - Single-user design (no multi-tenancy)
   - WebSocket support not implemented for real-time updates

7. **Data Persistence**
   - SQLite for keyword index (single-writer)
   - Qdrant local storage in `storage/qdrant/`
   - No automated backup/restore

### Assumptions

1. **Document Format**
   - RFP documents follow standard procurement formats
   - Addenda named with "Addendum N" pattern
   - PDFs are text-extractable (not scanned images)

2. **Query Patterns**
   - Questions are in English
   - Domain-specific terminology (RFP, procurement, bidding)
   - Users understand search mode tradeoffs

3. **Infrastructure**
   - Single-machine deployment (embedded Qdrant)
   - NVIDIA API available with valid credentials
   - Sufficient RAM for embedding batch processing (≥8GB)

4. **Data Model**
   - One bid per folder in `data/{bid_id}/`
   - Bid IDs are unique alphanumeric strings
   - Chunk IDs are deterministic (content hash)

5. **Quality Expectations**
   - Confidence scores are heuristic (0.0-1.0)
   - Citations may include context beyond exact answer
   - Reranking improves precision but adds latency

## Deliverables

### JSON Output Files (per bid folder)
Located in `outputs/json/`:
- `Bid1_extraction.json` - Extracted fields with citations and confidence
- `Bid2_extraction.json` - Extracted fields with citations and confidence

### Retrieval Evaluation Report
- `outputs/evaluation/retrieval_report.md` - Recall@k and MRR results for each configuration

### Sample Q&A Log
- `outputs/qa_log.json` - 10+ questions with cited answers

### Agent Trace
- `outputs/traces/extraction_trace.json` - Full extraction run trace

### Architecture Diagram
- Included above in [Architecture](#architecture) section (Mermaid)

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make changes with tests
4. Run test suite: `python -m pytest tests/test_core.py tests/test_ingestion.py tests/test_search.py -v`
5. Submit pull request
>>>>>>> cc5713c822699d0bb6bcb5943f8319d87a5dde1d

## License

[MIT License](LICENSE)
