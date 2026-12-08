import { FileText, Loader2, X } from 'lucide-react';
import { ProgressBar } from '../components/ProgressBar';

export type IngestFileStatus =
  | 'pending'
  | 'uploading'
  | 'uploaded'
  | 'parsing'
  | 'chunking'
  | 'embedding'
  | 'indexing'
  | 'indexed'
  | 'error';

export interface IngestFileItem {
  file: File;
  status: IngestFileStatus;
  progress: number;
  error?: string;
}

export interface IngestFileRowProps {
  item: IngestFileItem;
  onRemove: () => void;
}

const SPINNING_STATUSES: IngestFileStatus[] = [
  'uploading',
  'parsing',
  'chunking',
  'embedding',
  'indexing',
];

export function IngestFileRow({ item, onRemove }: IngestFileRowProps) {
  const { file, status, progress, error } = item;
  const spinning = SPINNING_STATUSES.includes(status);
  const done = status === 'indexed';
  const failed = status === 'error';

  const iconColor = failed
    ? 'var(--danger)'
    : done
    ? 'var(--success)'
    : 'var(--fg-muted)';

  return (
    <div className="ingest-file-item">
      <div className="ingest-file-info">
        <div className="ingest-file-icon" style={{ color: iconColor }}>
          {spinning ? <Loader2 size={13} className="spin" /> : <FileText size={13} />}
        </div>
        <div className="ingest-file-meta">
          <div className="ingest-file-name" title={file.name}>
            {file.name}
          </div>
          <div className="ingest-file-meta-line">
            <span className="ingest-file-type">{file.type || 'application/octet-stream'}</span>
            <span className="ingest-file-size">
              {(file.size / 1024).toFixed(1)} KB
            </span>
          </div>
        </div>
      </div>
      <div className="ingest-file-progress">
        <ProgressBar value={progress} size="sm" className="ingest-progress" />
        {failed && error ? (
          <span className="ingest-file-error" title={error}>
            {error}
          </span>
        ) : null}
      </div>
      <button
        className="ingest-file-remove"
        onClick={onRemove}
        aria-label={`Remove ${file.name}`}
      >
        <X size={13} />
      </button>
    </div>
  );
}
