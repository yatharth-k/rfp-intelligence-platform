import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, CircleAlert, FileText, FolderInput, MessageSquareText, RefreshCw, UploadCloud, X } from 'lucide-react';
import { errorMessage, indexDocuments, uploadFiles } from '../api';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toast';
import { useWorkspace } from '../components/Workspace';
import { Notice, bidLink, countLabel } from '../components/WorkspaceUI';
import type { IndexResponse } from '../types';

const acceptedFiles = ['.pdf', '.html', '.htm', '.txt'];

function sizeLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export default function Ingest() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'folder' ? 'folder' : 'upload');
  const [bidId, setBidId] = useState(params.get('bid') || '');
  const [files, setFiles] = useState<File[]>([]);
  const [dragging, setDragging] = useState(false);
  const [force, setForce] = useState(params.get('force') === 'true');
  const [phase, setPhase] = useState<'uploading' | 'indexing' | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<IndexResponse | null>(null);
  const [uploaded, setUploaded] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const { bids, refresh } = useWorkspace();
  const { addToast } = useToast();
  const isBusy = phase !== null;

  function addFiles(incoming: FileList | null) {
    if (isBusy || !incoming?.length) return;
    const next = Array.from(incoming);
    const valid = next.filter((file) => acceptedFiles.some((extension) => file.name.toLowerCase().endsWith(extension)));
    setError(valid.length < next.length ? 'Choose PDF, HTML, or plain text files.' : '');
    setUploaded(false);
    setResult(null);
    setFiles((existing) => {
      const byName = new Map(existing.map((file) => [file.name.toLowerCase(), file]));
      valid.forEach((file) => byName.set(file.name.toLowerCase(), file));
      return Array.from(byName.values());
    });
  }

  function changeMode(next: 'folder' | 'upload') {
    setMode(next);
    setError('');
    setResult(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const bid = bidId.trim();
    if (isBusy || !bid || (mode === 'upload' && !files.length)) return;
    setError('');
    setResult(null);
    try {
      if (mode === 'upload' && !uploaded) {
        setPhase('uploading');
        await uploadFiles(bid, files);
        setUploaded(true);
      }
      setPhase('indexing');
      const { data } = await indexDocuments(bid, mode === 'folder' && force);
      setResult(data);
      setFiles([]);
      setUploaded(false);
      addToast({
        title: data.files_failed ? 'Indexing finished with warnings' : 'Indexing complete',
        description: data.bid_id,
        variant: data.files_failed ? 'warning' : 'success',
      });
      void refresh();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPhase(null);
    }
  }

  const action = phase === 'uploading' ? 'Uploading files…' : phase === 'indexing' ? 'Indexing documents…'
    : mode === 'upload' && !uploaded ? 'Upload and index' : 'Index bid';

  return (
    <div className="page">
      <PageHeader title="Ingest" subtitle="Upload documents to a bid or refresh an existing index." />
      <div className="work-grid ingest-grid">
        <form className="panel form-panel" onSubmit={(event) => void submit(event)} aria-busy={isBusy}>
          <div className="section-heading"><h2>Add bid documents</h2></div>
          <div className="segmented" role="group" aria-label="Document source">
            <button type="button" aria-pressed={mode === 'upload'} disabled={isBusy} onClick={() => changeMode('upload')}>
              <UploadCloud size={16} aria-hidden="true" /> Upload files
            </button>
            <button type="button" aria-pressed={mode === 'folder'} disabled={isBusy} onClick={() => changeMode('folder')}>
              <FolderInput size={16} aria-hidden="true" /> Index existing folder
            </button>
          </div>

          <div className="field bid-id-field">
            <label htmlFor="ingest-bid-id">Bid ID</label>
            <input id="ingest-bid-id" className="mono" aria-describedby="bid-id-hint" value={bidId}
              placeholder="e.g. RFP-2027-014" required disabled={isBusy} maxLength={100}
              list="existing-bid-ids" onChange={(event) => {
                setBidId(event.target.value);
                setResult(null);
                setUploaded(false);
              }} />
            <datalist id="existing-bid-ids">{bids.map((bid) => <option key={bid.bid_id} value={bid.bid_id} />)}</datalist>
            <small id="bid-id-hint">{mode === 'upload'
              ? 'Use an existing bid ID to add documents to that bid.'
              : 'Enter the name of a folder inside the project’s data directory.'}</small>
          </div>

          {mode === 'upload' ? (
            <>
              <input className="sr-only" aria-label="Select document files" ref={fileInput} type="file" multiple
                accept={acceptedFiles.join(',')} tabIndex={-1} disabled={isBusy}
                onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
              <div className={'dropzone' + (dragging ? ' dragging' : '')}
                onDragOver={(event) => { event.preventDefault(); if (!isBusy) setDragging(true); }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
                }}
                onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}>
                <UploadCloud size={25} strokeWidth={1.55} aria-hidden="true" />
                <div><strong>Drop files here</strong><p>PDF, HTML, and plain text</p></div>
                <Button variant="outline" size="sm" disabled={isBusy} onClick={() => fileInput.current?.click()}>Choose files</Button>
              </div>
              {files.length > 0 && (
                <div className="upload-list">
                  <h3>{countLabel(files.length, 'file')} selected</h3>
                  <ul>
                    {files.map((file) => (
                      <li className="upload-row" key={file.name}>
                        <FileText size={17} aria-hidden="true" />
                        <strong>{file.name}</strong><small className="mono">{sizeLabel(file.size)}</small>
                        <button type="button" className="icon-button" disabled={isBusy} aria-label={'Remove ' + file.name}
                          onClick={() => { setFiles(files.filter((item) => item !== file)); setUploaded(false); }}>
                          <X size={16} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <label className="checkbox-field">
              <input type="checkbox" checked={force} disabled={isBusy} onChange={(event) => setForce(event.target.checked)} />
              <span><strong>Rebuild the bid index</strong><small>Process every file, including unchanged documents.</small></span>
            </label>
          )}

          {error && <Notice tone="error">{error}</Notice>}
          {uploaded && !isBusy && error && <Notice>Files are saved. Try indexing again when you’re ready.</Notice>}
          <div className="form-actions">
            <Button type="submit" loading={isBusy} disabled={!bidId.trim() || (mode === 'upload' && !files.length)}>
              {!isBusy && (mode === 'upload' && !uploaded
                ? <UploadCloud size={16} aria-hidden="true" /> : <RefreshCw size={15} aria-hidden="true" />)}
              {action}
            </Button>
          </div>
        </form>

        <aside className="panel aside-panel ingest-status" aria-live="polite">
          <h2>{result ? 'Indexing result' : isBusy ? 'Indexing status' : 'Prepare your files'}</h2>
          {isBusy && (
            <div className="index-activity" role="status">
              <strong>{action}</strong>
              <progress aria-label={action} />
              <p>{phase === 'uploading'
                ? 'Indexing starts after the upload finishes.'
                : 'The documents are being parsed and indexed for search.'}</p>
            </div>
          )}
          {result && (
            <div className="stack">
              <div className={'index-state' + (result.files_failed ? ' index-state-warning' : '')}>
                {result.files_failed ? <CircleAlert size={17} aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}
                <strong className="mono">{result.bid_id}</strong>
              </div>
              <dl className="result-summary">
                <div><dt>Documents indexed</dt><dd className="mono">{result.files_indexed}</dd></div>
                <div><dt>Passages added</dt><dd className="mono">{result.chunks_added}</dd></div>
                <div><dt>Unchanged</dt><dd className="mono">{result.files_unchanged}</dd></div>
                {result.files_failed > 0 && <div><dt>Files needing attention</dt><dd className="mono">{result.files_failed}</dd></div>}
              </dl>
              {result.degraded && <Notice tone="warning">Some documents are available through keyword search only.</Notice>}
              {result.warnings.length > 0 && (
                <details className="disclosure">
                  <summary>Indexing details</summary>
                  <ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
                </details>
              )}
              <div className="aside-actions">
                <Link className="text-link" to={bidLink('/documents', result.bid_id)}>
                  View documents <ArrowRight size={16} aria-hidden="true" />
                </Link>
                <Link className="text-link" to={bidLink('/ask', result.bid_id)}>
                  <MessageSquareText size={16} aria-hidden="true" /> Ask about this bid
                </Link>
              </div>
            </div>
          )}
          {!isBusy && !result && (
            <ul className="tips-list">
              <li>Use one bid ID for the solicitation, addenda, and supporting documents.</li>
              <li>PDFs need selectable text. Scanned pages may require OCR before uploading.</li>
              <li>Uploading a file with the same name replaces that file within the bid.</li>
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
