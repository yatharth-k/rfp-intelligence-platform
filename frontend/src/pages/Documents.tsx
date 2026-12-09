import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, BookOpen, FileText, FolderOpen, MessageSquareText, RefreshCw, Search } from 'lucide-react';
import { errorMessage, getDocumentChunks, listDocuments } from '../api';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../components/Workspace';
import { BidSelect, BidStatus, EmptyState, Notice, bidLink, countLabel, docTypeLabel, pageRange, reindexLink } from '../components/WorkspaceUI';
import type { Chunk, Document } from '../types';

function fileFormat(name: string) {
  const extension = name.includes('.') ? name.split('.').pop()?.toLowerCase() : '';
  return extension === 'htm' ? 'HTML' : extension?.toUpperCase() || '—';
}

export default function Documents() {
  const { bids, loading } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const bidId = params.get('bid') || bids[0]?.bid_id || '';
  const fileParam = params.get('file');
  const highlighted = params.get('chunk');
  const [filter, setFilter] = useState('');
  const [format, setFormat] = useState('');
  const [listing, setListing] = useState<{ bid: string; files: Document[] } | null>(null);
  const [passages, setPassages] = useState<{ bid: string; file: string; chunks: Chunk[] } | null>(null);
  const [filesError, setFilesError] = useState('');
  const [chunksError, setChunksError] = useState('');
  const reader = useRef<HTMLElement>(null);

  const files = listing?.bid === bidId ? listing.files : null;
  const selected = files?.find((file) => file.file_name === fileParam) || (!fileParam ? files?.[0] : undefined);
  const fileName = selected?.file_name;
  const chunks = passages?.bid === bidId && passages.file === fileName ? passages.chunks : null;
  const formats = Array.from(new Set(files?.map((file) => fileFormat(file.file_name)) || [])).sort();
  const matches = files?.filter((file) =>
    (!format || fileFormat(file.file_name) === format)
    && file.file_name.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  useEffect(() => {
    setFilesError('');
    setFilter('');
    setFormat('');
    if (!bidId) return;
    const request = new AbortController();
    listDocuments(bidId, request.signal).then(
      ({ data }) => { if (!request.signal.aborted) setListing({ bid: bidId, files: data.documents }); },
      (failure) => { if (!request.signal.aborted) setFilesError(errorMessage(failure)); },
    );
    return () => request.abort();
  }, [bidId]);

  useEffect(() => {
    setChunksError('');
    if (!bidId || !fileName) return;
    const request = new AbortController();
    getDocumentChunks(bidId, fileName, request.signal).then(
      ({ data }) => { if (!request.signal.aborted) setPassages({ bid: bidId, file: fileName, chunks: data.chunks }); },
      (failure) => { if (!request.signal.aborted) setChunksError(errorMessage(failure)); },
    );
    return () => request.abort();
  }, [bidId, fileName]);

  useEffect(() => {
    if (highlighted && chunks?.some((chunk) => chunk.chunk_id === highlighted)) {
      const element = document.getElementById('passage-' + highlighted);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlighted, chunks]);

  function viewFile(name: string, focusReader = false) {
    setParams({ bid: bidId, file: name });
    if (focusReader) requestAnimationFrame(() => {
      reader.current?.focus({ preventScroll: true });
      reader.current?.scrollIntoView({ block: 'start' });
    });
  }

  return (
    <div className="page documents-page">
      <PageHeader title="Documents" subtitle="Browse indexed files and inspect the passages behind search results and answers." />

      {!bidId && !loading && (
        <section className="panel">
          <EmptyState icon={<FolderOpen size={22} />} title="No indexed documents"
            action={<Link to="/ingest" className="btn btn-primary btn-sm">Add documents</Link>}>
            Upload files or index a bid folder to browse its contents.
          </EmptyState>
        </section>
      )}

      {(bidId || loading) && (
        <section className="panel document-library" aria-labelledby="file-list-title">
          <div className="panel-heading">
            <div><h2 id="file-list-title">Bid files</h2><p>{files ? countLabel(files.length, 'document') : 'Select a bid to see its documents.'}</p></div>
            {bidId && <div className="toolbar-actions">
              <Link className="btn btn-outline btn-sm" to={reindexLink(bidId)}>
                <RefreshCw size={15} aria-hidden="true" /> Reindex bid
              </Link>
              <Link className="btn btn-primary btn-sm" to={bidLink('/ask', bidId)}>
                <MessageSquareText size={15} aria-hidden="true" /> Ask about this bid
              </Link>
            </div>}
          </div>
          <div className="document-filters">
            <BidSelect bids={bids} value={bidId} disabled={loading} onChange={(value) => setParams({ bid: value })} />
            <label className="field">
              <span>Find a document</span>
              <span className="search-field">
                <Search size={16} aria-hidden="true" />
                <input value={filter} placeholder="Search file names" onChange={(event) => setFilter(event.target.value)} />
              </span>
            </label>
            <label className="field">
              <span>File format</span>
              <select value={format} onChange={(event) => setFormat(event.target.value)}>
                <option value="">All formats</option>
                {formats.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
              </select>
            </label>
          </div>

          {filesError && <div className="panel-inset compact-inset"><Notice tone="error">{filesError}</Notice></div>}
          {!files && !filesError && <p className="center-status" role="status"><span className="loading-ring" /> Loading files…</p>}
          {files && !files.length && <p className="center-status">This bid has no indexed files.</p>}
          {matches && files?.length && !matches.length ? <p className="center-status">No files match these filters.</p> : null}
          {matches && matches.length > 0 && (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Bid documents table">
              <table className="data-table documents-table">
                <thead>
                  <tr><th scope="col">Document</th><th scope="col">Bid</th><th scope="col">Type</th>
                    <th scope="col">Status</th><th scope="col" className="numeric">Pages</th>
                    <th scope="col" className="numeric">Passages</th><th scope="col" className="align-end">Actions</th></tr>
                </thead>
                <tbody>
                  {matches.map((file) => (
                    <tr key={file.file_name} className={file.file_name === fileName ? 'selected-row' : undefined}>
                      <th scope="row">
                        <button type="button" className="document-name" aria-pressed={file.file_name === fileName}
                          onClick={() => viewFile(file.file_name)}>
                          <FileText size={16} aria-hidden="true" /><span>{file.file_name}</span>
                        </button>
                      </th>
                      <td className="mono">{bidId}</td>
                      <td><strong className="file-format mono">{fileFormat(file.file_name)}</strong><small>{docTypeLabel(file.doc_type)}</small></td>
                      <td><BidStatus status={file.chunk_count > 0 ? 'indexed' : 'pending'} /></td>
                      <td className="numeric mono">{file.page_count}</td>
                      <td className="numeric mono">{file.chunk_count}</td>
                      <td className="align-end">
                        <button type="button" className="text-link" aria-label={'View passages for ' + file.file_name}
                          onClick={() => viewFile(file.file_name, true)}>
                          View <ArrowDown size={13} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {selected && (
        <section ref={reader} tabIndex={-1} className="panel document-detail" aria-label="Document passages">
          <header className="panel-heading document-heading">
            <BookOpen size={19} strokeWidth={1.65} aria-hidden="true" />
            <div><h2>{selected.file_name}</h2><p className="mono">{countLabel(selected.page_count, 'page')} · {countLabel(selected.chunk_count, 'passage')}</p></div>
          </header>
          <div className="document-passages">
            {chunksError && <Notice tone="error">{chunksError}</Notice>}
            {!chunks && !chunksError && <p className="muted" role="status">Loading passages…</p>}
            {chunks && !chunks.length && <p className="muted">No passages were indexed for this file.</p>}
            {highlighted && chunks && !chunks.some((chunk) => chunk.chunk_id === highlighted) && (
              <Notice>The cited passage may have moved after reindexing. Browse the current passages below.</Notice>
            )}
            {chunks?.map((chunk) => (
              <article className={'passage' + (chunk.chunk_id === highlighted ? ' passage-highlighted' : '')}
                id={'passage-' + chunk.chunk_id} key={chunk.chunk_id} tabIndex={-1}>
                <header>
                  <span className="page-ref mono">{pageRange(chunk.page_start, chunk.page_end)}</span>
                  <span>{chunk.kind === 'table' ? 'Table' : docTypeLabel(chunk.doc_type)}</span>
                  {highlighted === chunk.chunk_id && <span className="pill pill-success">Cited passage</span>}
                </header>
                {chunk.section && <h3>{chunk.section}</h3>}
                <p className="passage-text">{chunk.text}</p>
              </article>
            ))}
          </div>
        </section>
      )}
      {fileParam && files && !selected && (
        <section className="panel">
          <EmptyState icon={<FileText size={22} />} title="This file is no longer indexed"
            action={files.length ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setParams({ bid: bidId })}>Open first file</button>
            ) : undefined}>
            Select a file in the bid library to see its current passages.
          </EmptyState>
        </section>
      )}
    </div>
  );
}
