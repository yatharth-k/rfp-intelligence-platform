import { useState } from 'react';
import { Loader2 } from 'lucide-react';

export type StatusVariant = 'indexed' | 'pending' | 'indexing' | 'failed' | 'not_indexed' | 'processing' | 'partial';

export interface StatusBadgeProps {
  variant: StatusVariant;
  error?: string;
  size?: 'sm' | 'md';
}

const VARIANT: Record<
  StatusVariant,
  { label: string; tone: 'success' | 'muted' | 'warning' | 'danger' | 'info' }
> = {
  indexed: { label: 'Indexed', tone: 'success' },
  pending: { label: 'Not indexed', tone: 'muted' },
  indexing: { label: 'Indexing', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
  not_indexed: { label: 'Not indexed', tone: 'muted' },
  processing: { label: 'Processing', tone: 'info' },
  partial: { label: 'Partial', tone: 'warning' },
};

export function StatusBadge({ variant, error, size = 'md' }: StatusBadgeProps) {
  const [showTooltip, setShowTooltip] = useState(false);
  const info = VARIANT[variant];
  const spinning = variant === 'indexing';

  return (
    <span
      className={`status-badge status-badge-${variant} status-badge-${size}`}
      onMouseEnter={() => (error ? setShowTooltip(true) : undefined)}
      onMouseLeave={() => setShowTooltip(false)}
      title={error || undefined}
      aria-label={`${info.label}${error ? `. ${error}` : ''}`}
    >
      {spinning && <Loader2 size={size === 'sm' ? 10 : 13} className="spin" />}
      <span className="status-badge-label">{info.label}</span>
      {showTooltip && error && <span className="status-badge-tooltip">{error}</span>}
    </span>
  );
}
