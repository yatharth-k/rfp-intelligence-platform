import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Upload, FileText, Loader2, AlertCircle, ArrowRight, FolderOpen } from 'lucide-react';
import { Card, CardHeader, CardContent } from '../components/Card';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { IngestFileRow, IngestFileItem, IngestFileStatus } from '../components/IngestFileRow';
import { ingestDocuments, indexDocuments, uploadFiles, listBids } from '../api';
import { useToast } from '../components/Toast';
import type { Bid } from '../types';

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB per file
const ACCEPTED_EXTENSIONS = ['.pdf', '.html', '.htm', '.txt'];

// Honest pipeline stages that map to the real backend operations (upload → ingest → index).
// Progress values reflect batch stage completion, not per-file telemetry, since the API
// processes files as a batch and does not stream per-file progress.
const PIPELINE_STAGES: { key: IngestFileStatus; label: string }[] = [
  { key: 'uploaded', label: 'Uploaded' },
  { key: 'parsing', label: 'Parsing' },
  { key: 'chunking', label: 'Chunking' },
  { key: 'embedding', label: 'Embedding' },
  { key: 'indexed', label: 'Indexed' },
];

type PipelinePhase = 'idle' | 'uploading' | 'ingesting' | 'indexing' | 'done' | 'error';

export default function Ingest() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState<'upload' | 'folder'>('upload');
  const [dragActive, setDragActive] = useState(false);
  const [bidId, setBidId] = useState('');
  const [folderPath, setFolderPath] = useState('');
  const [existingBids, setExistingBids] = useState<Bid[]>([]);
  const [files, setFiles] = useState<IngestFileItem[]>([]);
  const [pipeline, setPipeline] = useState<PipelinePhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<
    | {
        ok_count?: number;
        partial_count?: number;
        failed_count?: number;
        total_pages?: number;
        warnings?: string[];
        index?: { chunks_added?: number };
        files_parsed?: number;
      }
    | null
  >(null);

  // Fetch existing bids on mount (for the Bid ID datalist)
  useEffect(() => {
    listBids()
      .then((res) => setExistingBids(res.data.bids || []))
      .catch(console.error);
  }, []);

  // Validation -----------------------------------------------------------
  const validateFile = useCallback(
    (file: File): string | null => {
      const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
      if (!ACCEPTED_EXTENSIONS.includes(ext)) {
        return `Unsupported file type "${ext}". Allowed: ${ACCEPTED_EXTENSIONS.join(', ')}.`;
      }
      if (file.size > MAX_FILE_SIZE) {
        return `File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max 50 MB.`;
      }
      return null;
    },
    [],
  );

  const addFiles = useCallback(
    (newFiles: File[]) => {
      const errors: string[] = [];
      const valid: IngestFileItem[] = [];
      newFiles.forEach((file) => {
        const err = validateFile(file);
        if (err) {
          errors.push(`“${file.name}”: ${err}`);
        } else {
          valid.push({ file, status: 'pending', progress: 0 });
        }
      });
      setFiles((prev) => [...prev, ...valid]);
      if (errors.length) {
        setError(errors.join(' | '));
        setTimeout(() => setError(null), 6000);
      }
    },
    [validateFile],
  );

  const removeFile = useCallback((index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearFiles = useCallback(() => setFiles([]), []);

  // Drag & drop ----------------------------------------------------------
  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(true);
  };
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(true);
  };
  const onDragLeave = () => setDragActive(false);
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    addFiles(dropped);
  };

  // Upload tab flow ------------------------------------------------------
  const handleUploadAndIngest = useCallback(async () => {
    if (!bidId) {
      setError('Please enter a Bid ID');
      return;
    }
    if (files.length === 0) {
      setError('Please select files to upload');
      return;
    }

    const invalid = files.find((f) => validateFile(f.file));
    if (invalid) {
      setError(`“${invalid.file.name}” failed validation.`);
      return;
    }

    setError(null);
    setResult(null);
    setPipeline('uploading');
    setFiles(
      files.map((f) => ({ ...f, status: 'uploading', progress: 20, error: undefined })),
    );

    try {
      // 1. Upload files to data/<bidId>/
      await uploadFiles(bidId, files.map((f) => f.file));
      setFiles(
        files.map((f) => ({ ...f, status: 'uploaded', progress: 50, error: undefined })),
      );

      // 2. Ingest (parse + chunk) from the bid folder
      setPipeline('ingesting');
      setFiles(
        files.map((f) => ({ ...f, status: 'parsing', progress: 65, error: undefined })),
      );
      const ingestRes = await ingestDocuments(bidId, `data/${bidId}`);
      setFiles(
        files.map((f) => ({ ...f, status: 'chunking', progress: 80, error: undefined })),
      );

      // 3. Index (embed + store) the chunks
      setPipeline('indexing');
      setFiles(
        files.map((f) => ({ ...f, status: 'embedding', progress: 90, error: undefined })),
      );
      const indexRes = await indexDocuments(bidId);
      setFiles(
        files.map((f) => ({ ...f, status: 'indexed', progress: 100, error: undefined })),
      );

      setPipeline('done');
      setResult({
        ...ingestRes.data,
        index: { chunks_added: indexRes.data.chunks_added ?? 0 },
      });
      addToast({
        title: 'Ingestion complete',
        description: `${resultFilesParsed(ingestRes.data)} files processed, ${indexRes.data.chunks_added ?? 0} chunks indexed for “${bidId}”`,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setPipeline('error');
      setFiles(
        files.map((f) =>
          f.status === 'uploading' || f.status === 'uploaded'
            ? { ...f, status: 'error', error: msg }
            : f,
        ),
      );
      addToast({ title: 'Ingestion failed', description: msg, variant: 'destructive' });
    }
  }, [bidId, files, addToast, validateFile]);

  const handleFolderIngest = async () => {
    if (!bidId) {
      setError('Please enter a Bid ID');
      return;
    }
    if (!folderPath) {
      setError('Please enter a folder path');
      return;
    }

    setError(null);
    setResult(null);
    setPipeline('ingesting');

    try {
      const ingestRes = await ingestDocuments(bidId, folderPath);
      setPipeline('indexing');
      const indexRes = await indexDocuments(bidId);
      setPipeline('done');
      setResult({
        ...ingestRes.data,
        index: { chunks_added: indexRes.data.chunks_added ?? 0 },
      });
      addToast({
        title: 'Ingestion complete',
        description: `${resultFilesParsed(ingestRes.data)} files processed, ${indexRes.data.chunks_added ?? 0} chunks indexed`,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setPipeline('error');
      addToast({ title: 'Ingestion failed', description: msg, variant: 'destructive' });
    }
  };

  const handleIndexOnly = () => {
    if (!bidId) {
      setError('Please enter a Bid ID');
      return;
    }
    setPipeline('indexing');
    indexDocuments(bidId)
      .then((r) =>
        setResult({ files_parsed: 0, index: { chunks_added: r.data.chunks_added ?? 0 } }),
      )
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg);
        setPipeline('error');
        addToast({ title: 'Indexing failed', description: msg, variant: 'destructive' });
      });
  };

  return (
    <div className="page">
      <div className="page-header">
        <h1>Ingest Documents</h1>
        <p className="page-subtitle">
          Upload RFP documents, then they are parsed, chunked, embedded and indexed for search.
        </p>
      </div>

      <div className="tabs">
        <button
          className={`tab ${activeTab === 'upload' ? 'active' : ''}`}
          onClick={() => setActiveTab('upload')}
        >
          <Upload size={18} /> Upload Files
        </button>
        <button
          className={`tab ${activeTab === 'folder' ? 'active' : ''}`}
          onClick={() => setActiveTab('folder')}
        >
          <FolderOpen size={18} /> Folder Path
        </button>
      </div>

      <div className="ingest-form">
        <Card>
          <CardHeader
            title={activeTab === 'upload' ? 'Upload & Ingest' : 'Ingest from Folder'}
          />
          <CardContent>
            <div className="form-grid">
              <Input
                label="Bid ID"
                value={bidId}
                onChange={(e) => setBidId(e.target.value)}
                placeholder="Enter new or existing Bid ID"
                list="bid-options"
                error={pipeline === 'error' ? error ?? undefined : undefined}
              />
              <datalist id="bid-options">
                {existingBids.map((b) => (
                  <option key={b.bid_id} value={b.bid_id} />
                ))}
              </datalist>

              {activeTab === 'upload' ? (
                <>
                  <div
                    className={`file-dropzone ${dragActive ? 'drag-over' : ''}`}
                    onDragEnter={onDragEnter}
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                  >
                    <input
                      type="file"
                      multiple
                      accept={ACCEPTED_EXTENSIONS.join(',')}
                      onChange={(e) => addFiles(Array.from(e.target.files ?? []))}
                      disabled={pipeline !== 'idle'}
                      className="file-input"
                    />
                    <div className="dropzone-content">
                      <Upload size={48} />
                      <p>
                        {dragActive
                          ? 'Drop files to upload'
                          : 'Drag & drop files here, or click to browse'}
                      </p>
                      <span className="file-types">
                        PDF, HTML, TXT • up to 50 MB each
                      </span>
                    </div>
                  </div>

                  {files.length > 0 && (
                    <div className="file-list">
                      <div className="file-list-header">
                        <span style={{ fontWeight: 600, fontSize: '12px', color: 'var(--fg-muted)' }}>
                          Files ({files.length})
                        </span>
                        {pipeline === 'idle' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={clearFiles}
                            disabled={pipeline !== 'idle'}
                          >
                            Clear all
                          </Button>
                        )}
                      </div>
                      {files.map((file, i) => (
                        <IngestFileRow
                          key={i}
                          item={file}
                          onRemove={() => removeFile(i)}
                        />
                      ))}
                    </div>
                  )}

                  {error && (
                    <div className="alert alert-error">
                      <AlertCircle size={18} />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="form-actions">
                    <Button
                      variant="secondary"
                      size="lg"
                      onClick={handleIndexOnly}
                      disabled={!bidId || pipeline !== 'idle'}
                    >
                      Index Only
                    </Button>
                    <Button
                      variant="primary"
                      size="lg"
                      loading={pipeline !== 'idle'}
                      onClick={handleUploadAndIngest}
                      disabled={pipeline !== 'idle'}
                    >
                      {pipeline === 'uploading' && <Loader2 size={18} />}
                      {pipeline !== 'idle' && pipeline !== 'done' ? 'Processing…' : 'Ingest Documents'}
                      {!pipeline && <ArrowRight size={18} />}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <Input
                    label="Folder Path"
                    value={folderPath}
                    onChange={(e) => setFolderPath(e.target.value)}
                    placeholder="data/Bid1"
                    helperText="Path relative to project root (e.g., data/Bid1)"
                    error={pipeline === 'error' ? error ?? undefined : undefined}
                  />

                  {error && (
                    <div className="alert alert-error">
                      <AlertCircle size={18} />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="form-actions">
                    <Button
                      variant="secondary"
                      size="lg"
                      onClick={handleIndexOnly}
                      disabled={!bidId || pipeline !== 'idle'}
                    >
                      Index Only
                    </Button>
                    <Button
                      variant="primary"
                      size="lg"
                      loading={pipeline !== 'idle'}
                      onClick={handleFolderIngest}
                      disabled={pipeline !== 'idle'}
                    >
                      {pipeline !== 'idle' ? 'Processing…' : 'Ingest Documents'}
                      {!pipeline && <ArrowRight size={18} />}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Pipeline status strip (shown once work begins) */}
        {pipeline !== 'idle' && (
          <Card className="pipeline-card">
            <CardHeader title="Pipeline status" subtitle="Uploaded → Parsing → Chunking → Embedding → Indexed" />
            <CardContent>
              <div className="pipeline-status">
                {PIPELINE_STAGES.map((stage) => {
                  const current =
                    stage.key ===
                    (pipeline === 'ingesting'
                      ? 'parsing'
                      : pipeline === 'indexing'
                      ? 'embedding'
                      : pipeline === 'done'
                      ? 'indexed'
                      : pipeline === 'uploading'
                      ? 'uploaded'
                      : 'pending');
                  const done = pipeline === 'done' || stage.key === 'uploaded';
                  return (
                    <div
                      key={stage.key}
                      className={`pipeline-step ${done ? 'pipeline-step-done' : ''} ${current ? 'pipeline-step-current' : 'pipeline-step-pending'}`}
                    >
                      <div className="pipeline-step-icon">
                        {done ? '✓' : current ? <Loader2 size={14} className="spin" /> : '○'}
                      </div>
                      <span className="pipeline-step-label">{stage.label}</span>
                    </div>
                  );
                })}
              </div>
              {pipeline === 'error' && (
                <div className="alert alert-error mt-2">
                  <AlertCircle size={16} />
                  <span>{error}</span>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {result && (
          <Card className="result-card">
            <CardHeader
              title="Ingestion Complete"
              subtitle={`${result.files_parsed ?? 0} files processed, ${result.index?.chunks_added ?? 0} chunks indexed`}
            />
            <CardContent>
              <div className="validation-summary">
                <div className="validation-stat">
                  <span className="stat-value success">{result.ok_count ?? 0}</span>
                  <span className="stat-label">OK</span>
                </div>
                <div className="validation-stat">
                  <span className="stat-value warning">{result.partial_count ?? 0}</span>
                  <span className="stat-label">Partial</span>
                </div>
                <div className="validation-stat">
                  <span className="stat-value danger">{result.failed_count ?? 0}</span>
                  <span className="stat-label">Failed</span>
                </div>
                <div className="validation-stat">
                  <span className="stat-value">{result.total_pages ?? 0}</span>
                  <span className="stat-label">Total Pages</span>
                </div>
              </div>

              {result.warnings && result.warnings.length > 0 && (
                <div className="warnings">
                  <h4 style={{ margin: '0 0 8px 0', fontSize: '13px', fontWeight: 600 }}>
                    Warnings:
                  </h4>
                  <ul>
                    {result.warnings.slice(0, 10).map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                    {result.warnings.length > 10 && (
                      <li>… and {result.warnings.length - 10} more</li>
                    )}
                  </ul>
                </div>
              )}

              <div className="form-actions">
                <Button
                  variant="primary"
                  onClick={() => navigate(`/documents?bid=${bidId}`)}
                >
                  <FileText size={18} />
                  View Documents
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => navigate(`/search?bid=${bidId}`)}
                >
                  <Upload size={18} />
                  Search
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function resultFilesParsed(data: { files_parsed?: number } | null | undefined): number {
  return data?.files_parsed ?? 0;
}
