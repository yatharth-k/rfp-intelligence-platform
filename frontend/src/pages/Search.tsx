import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, FileText, Search as SearchIcon, SlidersHorizontal } from 'lucide-react';
import { errorMessage, searchDocuments } from '../api';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../components/Workspace';
import { EmptyState, Notice, countLabel, docTypeLabel, pageRange, sourceLink } from '../components/WorkspaceUI';
import type { SearchResponse } from '../types';

const modes = [
  { value: 'hybrid', label: 'Hybrid', description: 'Combine keywords and semantic similarity.' },
  { value: 'bm25', label: 'Keyword', description: 'Match terms and quoted phrases.' },
  { value: 'dense', label: 'Semantic', description: 'Match passages by meaning.' },
  { value: 'hybrid_rerank', label: 'Hybrid + rerank', description: 'Reorder hybrid results with the reranking model.' },
];

const commonWords = new Set(['and', 'are', 'for', 'from', 'that', 'the', 'this', 'what', 'when', 'where', 'which', 'with']);

function PassagePreview({ text, query }: { text: string; query: string }) {
  const tokens = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const words = Array.from(new Set(tokens.filter((token) => token.length > 2 && !commonWords.has(token)))).slice(0, 12);
  const pattern = words.length
    ? new RegExp('(?<![\\p{L}\\p{N}])(' + words.join('|') + ')(?![\\p{L}\\p{N}])', 'iu')
    : null;
  const offset = pattern?.exec(text)?.index ?? 0;
  const contextStart = offset > 220 ? offset - 130 : 0;
  const boundary = contextStart ? text.indexOf(' ', contextStart) : -1;
  const start = boundary > contextStart && boundary < offset ? boundary + 1 : contextStart;
  const cutoff = text.lastIndexOf(' ', start + 460);
  const end = cutoff > start + 350 && text.length > start + 460 ? cutoff : start + 460;
  const sample = text.slice(start, end);
  return (
    <p className="passage-text">
      {start > 0 && '…'}{pattern ? sample.split(pattern).map((part, index) =>
        index % 2 ? <mark key={index}>{part}</mark> : part,
      ) : sample}{end < text.length && '…'}
    </p>
  );
}

export default function Search() {
  const { bids, health } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const submitted = params.get('q') || '';
  const submittedMode = params.get('mode') || 'hybrid';
  const submittedBids = params.getAll('bid').join('\n');
  const submittedLimit = Number(params.get('top_k') || '10');
  const [query, setQuery] = useState(submitted);
  const [scope, setScope] = useState<string[]>(params.getAll('bid'));
  const [mode, setMode] = useState(submittedMode);
  const [limit, setLimit] = useState(submittedLimit);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const modeDescription = modes.find((option) => option.value === mode)?.description;

  useEffect(() => {
    setQuery(submitted);
    setMode(submittedMode);
    setScope(submittedBids ? submittedBids.split('\n') : []);
    setLimit(submittedLimit);
  }, [submitted, submittedMode, submittedBids, submittedLimit]);

  useEffect(() => {
    setResult(null);
    setError('');
    if (!submitted.trim()) {
      setLoading(false);
      return;
    }
    const request = new AbortController();
    setLoading(true);
    searchDocuments(submitted, submittedBids ? submittedBids.split('\n') : [], submittedLimit, submittedMode, request.signal).then(
      ({ data }) => { if (!request.signal.aborted) setResult(data); },
      (failure) => { if (!request.signal.aborted) setError(errorMessage(failure)); },
    ).finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [submitted, submittedBids, submittedLimit, submittedMode, revision]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!query.trim()) return;
    const next = new URLSearchParams({ q: query.trim(), mode, top_k: String(limit) });
    scope.forEach((bidId) => next.append('bid', bidId));
    setParams(next);
    setRevision((value) => value + 1);
  }

  return (
    <div className="page">
      <PageHeader title="Search" subtitle="Find passages across your bid library and open the cited documents." />

      <form className="panel search-panel" onSubmit={submit}>
        <div className="search-controls">
          <label className="field query-field">
            <span>Search documents</span>
            <span className="search-field query-input">
              <SearchIcon size={18} aria-hidden="true" />
              <input value={query} onChange={(event) => setQuery(event.target.value)}
                type="search" maxLength={4000} required placeholder="e.g. submission deadline or warranty requirements" />
            </span>
          </label>
          <Button type="submit" disabled={!query.trim()}>Search</Button>
        </div>
        <details className="search-options">
          <summary>
            <SlidersHorizontal size={15} aria-hidden="true" /> Search options
            <span>{scope.length ? countLabel(scope.length, 'bid') : 'All bids'}</span>
            <ChevronDown size={15} className="disclosure-chevron" aria-hidden="true" />
          </summary>
          <div className="options-grid">
            <fieldset className="scope-options">
              <legend>Limit to bids</legend>
              <div className="checklist">
                {bids.length ? bids.map((bid) => (
                  <label key={bid.bid_id} className="mono">
                    <input type="checkbox" checked={scope.includes(bid.bid_id)} onChange={(event) => {
                      setScope((current) => event.target.checked ? [...current, bid.bid_id] : current.filter((item) => item !== bid.bid_id));
                    }} />
                    {bid.bid_id}
                  </label>
                )) : <span>No indexed bids yet.</span>}
              </div>
              {scope.length > 0 && <Button variant="ghost" size="sm" onClick={() => setScope([])}>Search all bids</Button>}
            </fieldset>
            <label className="field">
              <span>Search mode</span>
              <select value={mode} onChange={(event) => setMode(event.target.value)}>
                {modes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <small>{modeDescription}</small>
            </label>
            <label className="field">
              <span>Result limit</span>
              <select value={limit} onChange={(event) => setLimit(Number(event.target.value))}>
                {[5, 10, 20, 50].map((value) => <option key={value} value={value}>{value} passages</option>)}
              </select>
            </label>
          </div>
        </details>
      </form>

      {error && <Notice tone="error">{error}</Notice>}
      {loading && <div className="panel center-status" role="status"><span className="loading-ring" /> Searching indexed passages…</div>}
      {result?.degraded && (
        <Notice tone="warning">
          {submittedMode === 'dense' || submittedMode === 'vector'
            ? 'Semantic search is unavailable. Change the search mode to Keyword or Hybrid.'
            : 'A search provider is unavailable. Showing results from the available indexes.'}
        </Notice>
      )}
      {result && result.results.length > 0 && (
        <section className="results-region panel" aria-label="Search results">
          <div className="panel-heading results-heading">
            <div><h2>Search results</h2><p>“{result.query}”</p></div>
            <span className="result-count mono" role="status">{countLabel(result.total_count, 'passage')}</span>
          </div>
          {result.results.map((row) => (
            <article className="result-row" key={row.chunk_id}>
              <header className="result-header">
                <FileText size={17} strokeWidth={1.65} aria-hidden="true" />
                <div className="result-title">
                  <h3>{row.file_name}</h3>
                  <div className="inline-meta">
                    <span className="mono">{row.bid_id}</span><span>{docTypeLabel(row.doc_type)}</span>
                    <span className="page-ref">{pageRange(row.page_start, row.page_end)}</span>
                  </div>
                </div>
                <Link to={sourceLink(row)} className="text-link source-action">
                  Open passage <ArrowUpRight size={14} aria-hidden="true" />
                </Link>
              </header>
              <div className="result-content">
                {row.section && <p className="section-caption">{row.section}</p>}
                <PassagePreview text={row.text} query={result.query} />
                {row.score !== null && Number.isFinite(row.score) && (
                  <small className="relevance">Relevance <span className="mono">{row.score.toFixed(3)}</span></small>
                )}
              </div>
            </article>
          ))}
        </section>
      )}
      {!loading && !error && (!result || !result.results.length) && (
        <section className="panel">
          <EmptyState icon={<SearchIcon size={22} />} title={result ? 'No matching passages' : 'Search your bid library'}
            action={!bids.length ? <Link to="/ingest" className="btn btn-primary btn-sm">Add documents</Link> : undefined}>
            {result ? 'Try different terms, choose another search mode, or search across all bids.'
              : health && !bids.length ? 'Index documents to make their contents searchable.'
                : 'Start with a phrase, requirement, document name, or keyword.'}
          </EmptyState>
        </section>
      )}
    </div>
  );
}
