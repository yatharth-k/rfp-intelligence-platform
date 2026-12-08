import { ComponentType, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Database, Search, HelpCircle, AlertCircle, Plus, LayoutList } from 'lucide-react';
import { Card, CardHeader, CardContent } from '../components/Card';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Table } from '../components/Table';
import { StatusBadge } from '../components/StatusBadge';
import { listBids, ingestDocuments, indexDocuments } from '../api';
import { useToast } from '../components/Toast';
import type { Bid } from '../types';

interface StatCard {
  label: string;
  value: number;
  context?: string;
  icon: ComponentType;
  color: string;
  href?: string;
}

type IndexingState = 'idle' | 'indexing' | 'done' | 'error';

export default function Dashboard() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [bids, setBids] = useState<Bid[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [indexing, setIndexing] = useState<Record<string, IndexingState>>({});
  const [confirmingBid, setConfirmingBid] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState('');

  useEffect(() => {
    fetchBids();
  }, []);

  const fetchBids = useCallback(async () => {
    try {
      setLoading(true);
      const res = await listBids();
      setBids(res.data.bids || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const handleIngestAndIndex = async (bidId: string) => {
    setIndexing((prev) => ({ ...prev, [bidId]: 'indexing' }));
    try {
      await ingestDocuments(bidId, `data/${bidId}`);
      const indexRes = await indexDocuments(bidId);
      await fetchBids();
      addToast({
        title: 'Re-index complete',
        description: `Indexed ${indexRes.data.chunks_added ?? 0} chunks for ${bidId}`,
        variant: 'success',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      addToast({ title: 'Re-index failed', description: msg, variant: 'destructive' });
      setIndexing((prev) => ({ ...prev, [bidId]: 'error' }));
    } finally {
      setIndexing((prev) => ({ ...prev, [bidId]: 'idle' }));
      setConfirmingBid(null);
    }
  };

  const handleReIndex = (bidId: string) => {
    setConfirmingBid(bidId);
  };

  const cancelReIndex = () => setConfirmingBid(null);

  const statCards: StatCard[] = [
    { label: 'Total Bids', value: bids.length, icon: FileText, color: 'var(--accent)' },
    {
      label: 'Indexed',
      value: bids.filter((b) => (b.n_chunks ?? 0) > 0).length,
      context: `of ${bids.length} bid${bids.length !== 1 ? 's' : ''}`,
      icon: Database,
      color: 'var(--success)',
      href: '/documents',
    },
    {
      label: 'Total Chunks',
      value: bids.reduce((sum, b) => sum + (b.n_chunks ?? 0), 0),
      icon: Search,
      color: 'var(--warning)',
    },
    {
      label: 'Total Files',
      value: bids.reduce((sum, b) => sum + (b.n_files ?? 0), 0),
      icon: HelpCircle,
      color: 'var(--danger)',
    },
  ];

  // Anomaly detection: bids with files but disproportionately few chunks
  const anomalies = bids.filter(
    (b) => (b.n_files ?? 0) > 0 && (b.n_chunks ?? 0) > 0 && (b.n_chunks ?? 0) < (b.n_files ?? 0),
  );

  const filteredBids = bids.filter((b) =>
    b.bid_id.toLowerCase().includes(tableFilter.toLowerCase()),
  );

  if (loading) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Dashboard</h1>
        </div>
        <div className="loading">Loading...</div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Dashboard</h1>
        <p className="page-subtitle">Overview of your RFP bids and indexing status</p>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertCircle size={20} />
          <span>Failed to load bids: {error}</span>
          <Button variant="ghost" size="sm" onClick={fetchBids}>
            Retry
          </Button>
        </div>
      )}

      {anomalies.length > 0 && (
        <Card className="anomaly-card">
          <CardHeader
            title="Indexing anomalies detected"
            subtitle="Some bids have files but fewer chunks than expected — re-index them"
          />
          <CardContent>
            <div className="anomaly-list">
              {anomalies.map((b) => (
                <div key={b.bid_id} className="anomaly-row">
                  <span className="anomaly-bid">{b.bid_id}</span>
                  <span className="anomaly-meta">
                    {b.n_files} files • {b.n_chunks} chunks
                  </span>
                  <span className="anomaly-hint">
                    Fewer chunks than files — may be partially indexed
                  </span>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={indexing[b.bid_id] === 'indexing'}
                    onClick={() => handleReIndex(b.bid_id)}
                  >
                    Re-index
                  </Button>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="stats-grid">
        {statCards.map((stat, i) => (
          <Card
            key={i}
            className="stat-card"
            onClick={
              stat.href ? () => navigate(stat.href as string) : undefined
            }
            style={{ cursor: stat.href ? 'pointer' : 'default' }}
          >
            <CardContent style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div className="stat-icon" style={{ color: stat.color }}>
                {(() => {
                  const Icon = stat.icon as ComponentType<{ size?: number }>;
                  return <Icon size={24} />;
                })()}
              </div>
              <div>
                <p className="stat-value">{stat.value}</p>
                <p className="stat-label">
                  {stat.label}{stat.context && <span className="stat-context">{stat.context}</span>}
                </p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader title="Quick actions" />
        <CardContent>
          <div className="quick-actions">
            <Button variant="primary" size="sm" onClick={() => navigate('/ingest')}>
              <Plus size={16} /> Upload new bid
            </Button>
            <Button variant="ghost" size="sm" onClick={() => navigate('/ask')}>
              <Search size={16} /> Ask a question
            </Button>
            <Button variant="ghost" size="sm" onClick={() => navigate('/search')}>
              <LayoutList size={16} /> Browse documents
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="bids-table-card">
        <CardHeader
          title="Bids"
          subtitle={`${filteredBids.length} bid${filteredBids.length !== 1 ? 's' : ''} found`}
        />
        <CardContent>
          <div className="table-toolbar">
            <Input
              placeholder="Filter bids…"
              value={tableFilter}
              onChange={(e) => setTableFilter(e.target.value)}
              className="table-filter"
            />
          </div>
          <Table
            columns={[
              { key: 'bid_id', header: 'Bid ID', width: '200px' },
              { key: 'n_files', header: 'Files', width: '100px', align: 'right' },
              { key: 'n_chunks', header: 'Chunks', width: '100px', align: 'right' },
              {
                key: 'status',
                header: 'Status',
                width: '150px',
                align: 'center',
                render: (val) => (
                  <StatusBadge
                    variant={(val as string) === 'indexed' ? 'indexed' : 'not_indexed'}
                    size="sm"
                  />
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                width: '240px',
                align: 'center',
                render: (_val, row) => {
                  const bidId = row.bid_id as string;
                  const isIndexing = indexing[bidId] === 'indexing';
                  return (
                    <div className="action-buttons">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => navigate(`/documents?bid=${bidId}`)}
                      >
                        View
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={isIndexing}
                        disabled={isIndexing || confirmingBid !== null}
                        onClick={() => handleReIndex(bidId)}
                      >
                        Re-index
                      </Button>
                    </div>
                  );
                },
              },
            ]}
            data={filteredBids}
            loading={loading}
            emptyMessage="No bids indexed yet. Go to Ingest to add documents."
            keyExtractor={(row) => row.bid_id as string}
          />
        </CardContent>
      </Card>

      {confirmingBid && (
        <div className="confirm-overlay" onClick={cancelReIndex}>
          <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <Card>
              <CardHeader
                title="Confirm re-index"
                subtitle={`Re-process and re-embed documents for "${confirmingBid}"?`}
              />
              <CardContent>
                <div className="confirm-actions">
                  <Button variant="ghost" size="sm" onClick={cancelReIndex}>
                    Cancel
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    loading={indexing[confirmingBid] === 'indexing'}
                    disabled={indexing[confirmingBid] === 'indexing'}
                    onClick={() => handleIngestAndIndex(confirmingBid)}
                  >
                    Re-index now
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
