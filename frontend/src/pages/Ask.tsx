import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, BookOpen, FileText, Send } from 'lucide-react';
import { askQuestion, errorMessage } from '../api';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../components/Workspace';
import { BidSelect, EmptyState, Notice, countLabel, pageRange, sourceLink } from '../components/WorkspaceUI';
import type { AskResponse } from '../types';

const suggestions = [
  'What is the proposal submission deadline?',
  'Which documents are required?',
  'What are the warranty requirements?',
];

export default function Ask() {
  const { bids, health, loading } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const bidId = params.get('bid') || (bids.length === 1 ? bids[0].bid_id : '');
  const [question, setQuestion] = useState('');
  const [result, setResult] = useState<AskResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const questionInput = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!bidId || !question.trim() || busy) return;
    request.current?.abort();
    const pending = new AbortController();
    request.current = pending;
    setBusy(true);
    setResult(null);
    setError('');
    try {
      const { data } = await askQuestion(
        bidId, question.trim(), 8, health?.capabilities.semantic ? 'hybrid' : 'bm25', pending.signal,
      );
      if (!pending.signal.aborted) setResult(data);
    } catch (failure) {
      if (!pending.signal.aborted) setError(errorMessage(failure));
    } finally {
      if (!pending.signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="page">
      <PageHeader title="Ask" subtitle="Ask a question about a bid and check the source passages." />
      <div className="work-grid ask-grid">
        <div className="research-column">
          <form className="panel form-panel" onSubmit={(event) => void submit(event)} aria-busy={busy}>
            <div className="section-heading"><h2>Ask about a bid</h2></div>
            <div className="bid-id-field">
              <BidSelect bids={bids} value={bidId} disabled={busy || loading} onChange={(bid) => {
                setParams({ bid });
                setResult(null);
                setError('');
              }} />
            </div>
            <label className="field">
              <span>Question</span>
              <textarea ref={questionInput} rows={3} value={question} maxLength={4000} required
                placeholder="e.g. Did an addendum change the deadline?" onChange={(event) => setQuestion(event.target.value)} />
            </label>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="form-actions">
              <Button type="submit" loading={busy} disabled={!bidId || !question.trim()}>
                {!busy && <Send size={15} aria-hidden="true" />} {busy ? 'Reviewing sources…' : 'Ask question'}
              </Button>
              {busy && <span className="muted" role="status">Looking for supporting passages.</span>}
            </div>
          </form>

          {!busy && !result && !error && !loading && !bids.length && (
            <section className="panel">
              <EmptyState icon={<FileText size={22} />} title="Index a bid to ask questions"
                action={<Link to="/ingest" className="btn btn-primary btn-sm">Add documents</Link>}>
                Answers use passages from your indexed documents.
              </EmptyState>
            </section>
          )}
          {result && (
            <section className="panel answer-panel" aria-labelledby="answer-title" aria-live="polite">
              <header className="question-record">
                <div><span>Question</span><p>{result.question}</p></div>
                <span className="mono">{result.bid_id}</span>
              </header>
              <div className="answer-body">
                <h2 id="answer-title">{result.not_found ? 'No supported answer found' : 'Answer'}</h2>
                <p className="answer-text">{result.answer}</p>
                {result.degraded && <Notice tone="warning">A provider was unavailable while answering this question.</Notice>}
              </div>
              {result.sources.length > 0 && (
                <div className="sources">
                  <h3><BookOpen size={16} aria-hidden="true" /> {countLabel(result.sources.length, 'source')}</h3>
                  {result.sources.map((source) => (
                    <div className="citation" key={source.chunk_id}>
                      <Link to={sourceLink(source)} className="citation-link">
                        <FileText size={16} aria-hidden="true" />
                        <span><strong>{source.file_name}</strong><small className="mono">{pageRange(source.page_start, source.page_end)}</small></span>
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </Link>
                      <blockquote>{source.text}</blockquote>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="panel aside-panel">
          <h2>Try a question</h2>
          <div className="suggestions">
            {suggestions.map((suggestion) => (
              <button type="button" key={suggestion} disabled={busy} onClick={() => {
                setQuestion(suggestion);
                questionInput.current?.focus();
              }}>
                {suggestion}<ArrowRight size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
