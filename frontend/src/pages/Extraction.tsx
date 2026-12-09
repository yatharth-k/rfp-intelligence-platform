import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, ClipboardCopy, FileText, ScanText } from 'lucide-react';
import { errorMessage, extractFields } from '../api';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toast';
import { useWorkspace } from '../components/Workspace';
import { BidSelect, EmptyState, Notice, pageRange, sourceLink } from '../components/WorkspaceUI';
import type { ExtractionResponse, FieldExtraction } from '../types';

const statuses: Record<FieldExtraction['status'], { label: string; tone: string }> = {
  found: { label: 'Confirmed', tone: 'success' },
  partial: { label: 'Needs review', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
  not_found: { label: 'Not found', tone: 'neutral' },
};

function title(field: string) {
  const name = field.replaceAll('_', ' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) return value.map(displayValue).join(', ');
  if (typeof value === 'object') return JSON.stringify(value, null, 2);
  return String(value);
}

export default function Extraction() {
  const { bids, loading, health } = useWorkspace();
  const { addToast } = useToast();
  const [params, setParams] = useSearchParams();
  const bidId = params.get('bid') || (bids.length === 1 ? bids[0].bid_id : '');
  const [result, setResult] = useState<ExtractionResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!bidId || busy) return;
    const pending = new AbortController();
    request.current?.abort();
    request.current = pending;
    setBusy(true);
    setError('');
    setResult(null);
    setFilter('all');
    try {
      const { data } = await extractFields(bidId, pending.signal);
      if (!pending.signal.aborted) setResult(data);
    } catch (failure) {
      if (!pending.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!pending.signal.aborted) setBusy(false);
    }
  }

  const fields = Object.entries(result?.fields || {});
  const visible = fields.filter(([, field]) => filter === 'all' || field.status === filter
    || (filter === 'partial' && field.status === 'failed'));

  return (
    <div className="page">
      <PageHeader title="Extraction" subtitle="Pull dates, terms, and other key facts from a bid and review their support." />
      <form className="panel extraction-toolbar" onSubmit={(event) => void submit(event)} aria-busy={busy}>
        <BidSelect bids={bids} value={bidId} disabled={busy || loading} onChange={(bid) => {
          setParams({ bid });
          setError('');
          setResult(null);
        }} />
        <Button type="submit" loading={busy} disabled={!bidId}>
          {!busy && <ScanText size={16} aria-hidden="true" />} {busy ? 'Extracting fields…' : 'Extract fields'}
        </Button>
      </form>

      {error && <Notice tone="error">{error}</Notice>}
      {!error && health && !health.capabilities.extraction && (
        <Notice>Field extraction requires a language model. Set <code>NVIDIA_LLM_KEY</code> or <code>NVIDIA_API_KEY</code> in the backend’s <code>.env</code> file and restart it.</Notice>
      )}
      {busy && <div className="panel center-status" role="status"><span className="loading-ring" /> Checking extracted values against their sources…</div>}
      {!busy && !result && !error && (
        <section className="panel">
          <EmptyState icon={<ScanText size={22} />} title={bids.length ? 'Ready to extract' : 'No indexed bids'}
            action={!loading && !bids.length ? <Link to="/ingest" className="btn btn-primary btn-sm">Add documents</Link> : undefined}>
            {bids.length ? 'Select a bid to review its extracted fields and source passages.'
              : 'Index the bid documents before extracting fields.'}
          </EmptyState>
        </section>
      )}

      {result && (
        <section className="panel extraction-results" aria-label="Extracted fields">
          <div className="panel-heading">
            <div><h2>Extracted fields</h2><p className="mono">{result.bid_id}</p></div>
            <Button variant="outline" size="sm" onClick={async () => {
              try {
                await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
                addToast({ title: 'Extraction copied', variant: 'success' });
              } catch {
                setError('The browser could not copy the extraction results.');
              }
            }}>
              <ClipboardCopy size={15} aria-hidden="true" /> Copy JSON
            </Button>
          </div>
          {result.status === 'partial' && (
            <div className="panel-inset"><Notice tone="warning">Some fields could not be extracted. Review the status of each field.</Notice></div>
          )}
          <dl className="extraction-counts" aria-label="Extraction results by status">
            <div><dt>Confirmed</dt><dd className="mono">{result.validation.passed}</dd></div>
            <div><dt>Needs review</dt><dd className="mono">{result.validation.failed}</dd></div>
            <div><dt>Not found</dt><dd className="mono">{result.validation.not_found}</dd></div>
          </dl>
          <div className="segmented filters" role="group" aria-label="Filter extracted fields">
            {[['all', 'All fields'], ['found', 'Confirmed'], ['partial', 'Needs review'], ['not_found', 'Not found']].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
          {visible.length === 0 && <p className="center-status">No fields match this filter.</p>}
          {visible.map(([name, field]) => (
            <details className="extracted-field" key={name}>
              <summary>
                <strong>{title(name)}</strong>
                <span className="value-preview">{displayValue(field.value)}</span>
                <span className={'pill pill-' + statuses[field.status].tone}>{statuses[field.status].label}</span>
                <ChevronDown size={16} className="disclosure-chevron" aria-hidden="true" />
              </summary>
              <div className="field-evidence">
                {field.value !== null && field.value !== undefined && (
                  <dl className="field-metadata">
                    <div><dt>Extracted value</dt><dd className="field-value">{displayValue(field.value)}</dd></div>
                    {Number.isFinite(field.confidence) && (
                      <div><dt>Confidence</dt><dd className="mono">{Math.round(field.confidence * 100)}%</dd></div>
                    )}
                  </dl>
                )}
                {field.notes && <p className="review-notes">{field.notes}</p>}
                {field.sources.length > 0 && (
                  <div className="field-sources">
                    <h3>Sources</h3>
                    {field.sources.map((source) => (
                      <div className="citation" key={source.chunk_id}>
                        <Link className="citation-link" to={sourceLink(source)}>
                          <FileText size={16} aria-hidden="true" />
                          <span><strong>{source.file_name}</strong><small className="mono">{pageRange(source.page_start, source.page_end)}</small></span>
                          <ArrowUpRight size={15} aria-hidden="true" />
                        </Link>
                        {source.quote && <blockquote>{source.quote}</blockquote>}
                      </div>
                    ))}
                  </div>
                )}
                {!field.notes && !field.sources.length && <p className="muted">No supporting passage was returned.</p>}
              </div>
            </details>
          ))}
        </section>
      )}
    </div>
  );
}
