import type { ReactNode } from 'react';
import { ChevronDown, CircleAlert, Info } from 'lucide-react';
import type { Bid, SourceLocation } from '../types';

export function BidSelect({
  bids, value, onChange, disabled = false,
}: {
  bids: Bid[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="field">
      <span>Bid</span>
      <span className="select-wrap">
        <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          <option value="">Select a bid</option>
          {bids.map((bid) => <option value={bid.bid_id} key={bid.bid_id}>{bid.bid_id}</option>)}
          {value && !bids.some((bid) => bid.bid_id === value) && <option value={value}>{value}</option>}
        </select>
        <ChevronDown size={16} aria-hidden="true" />
      </span>
    </label>
  );
}

export function EmptyState({
  icon, title, children, action,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warning' | 'error' }) {
  const Icon = tone === 'info' ? Info : CircleAlert;
  return (
    <div className={'notice notice-' + tone} role={tone === 'error' ? 'alert' : undefined}>
      <Icon size={18} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function BidStatus({ status }: { status: string }) {
  const statuses: Record<string, { label: string; tone: string }> = {
    indexed: { label: 'Indexed', tone: 'success' },
    needs_reindex: { label: 'Refresh needed', tone: 'warning' },
    keyword_only: { label: 'Keyword only', tone: 'neutral' },
    processing: { label: 'Processing', tone: 'info' },
    pending: { label: 'Pending', tone: 'info' },
    failed: { label: 'Failed', tone: 'danger' },
  };
  const { label, tone } = statuses[status] || { label: 'Unavailable', tone: 'neutral' };
  return <span className={'pill pill-' + tone}>{label}</span>;
}

const documentTypes: Record<string, string> = {
  rfp: 'RFP', addendum: 'Addendum', spec: 'Specifications', affidavit: 'Affidavit', bid_page: 'Bid page',
};

export function docTypeLabel(docType: string) {
  return documentTypes[docType] || 'Document';
}

export function pageRange(start: number, end: number) {
  return start === end ? 'Page ' + start : 'Pages ' + start + '–' + end;
}

export function bidLink(path: string, bid: string) {
  return path + '?' + new URLSearchParams({ bid }).toString();
}

export function reindexLink(bid: string) {
  return '/ingest?' + new URLSearchParams({ bid, mode: 'folder', force: 'true' }).toString();
}

export function sourceLink(source: SourceLocation) {
  return '/documents?' + new URLSearchParams({
    bid: source.bid_id, file: source.file_name, chunk: source.chunk_id,
  }).toString();
}

export function countLabel(count: number, singular: string, plural = singular + 's') {
  return count.toLocaleString() + ' ' + (count === 1 ? singular : plural);
}
