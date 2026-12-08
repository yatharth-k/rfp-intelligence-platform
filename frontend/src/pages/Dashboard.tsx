import { ComponentType, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FileText,
  Database,
  Search,
  AlertCircle,
  Plus,
  LayoutList,
  AlertTriangle,
  LayoutDashboard,
} from 'lucide-react';
import { Card, CardHeader, CardContent } from '../components/Card';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Table } from '../components/Table';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge, type StatusVariant } from '../components/StatusBadge';
import { listBids, ingestDocuments, indexDocuments } from '../api';
import { useToast } from '../components/Toast';
import type { Bid } from '../types';

interface StatCard {
  label: string;
  value: number;
  context?: string;
  icon: ComponentType;
  color: 'accent' | 'success' | 'warning' | 'danger';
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
    {
      label: 'Total Bids',
      value: bids.length,
      icon: LayoutDashboard,
      color: 'accent',
    },
    {
      label: 'Indexed Bids',
      value: bids.filter((b) => (b.n_chunks ?? 0) > 0).length,
      context: `of ${bids.length} bid${bids.length !== 1 ? 's' : ''}`,
      icon: Database,
      color: 'success',
      href: '/documents',
    },
    {
      label: 'Total Chunks',
      value: bids.reduce((sum, b) => sum + (b.n_chunks ?? 0), 0),
      icon: Search,
      color: 'warning',
    },
    {
      label: 'Total Files',
      value: bids.reduce((sum, b) => sum + (b.n_files ?? 0), 0),
      icon: FileText,
      color: 'danger',
    },
  ];

  // Anomaly detection: bids with files but disproportionately few chunks
  const anomalies = bids.filter(
    (b) => (b.n_files ?? 0) > 0 && (b.n_chunks ?? 0) > 0 && (b.n_chunks ?? 0) < (b.n_files ?? 0),
  );

  const filteredBids = bids.filter((b) =>
    b.bid_id.toLowerCase().includes(tableFilter.toLowerCase()),
  );

  const statusVariant = (status: string | null | undefined): StatusVariant => {
    switch (status) {
      case 'indexed':
        return 'indexed';
      case 'processing':
        return 'processing';
      case 'failed':
        return 'failed';
      case 'partial':
        return 'partial';
      default:
        return 'not_indexed';
    }
  };

  if (loading) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Dashboard</h1>
        </div>
        <div className="loading">Loading bids…</div>
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="Dashboard"
        subtitle="Overview of your RFP bids and indexing status."
      />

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
        <div className="anomaly-alert">
          <AlertTriangle size={20} />
          <div className="anomaly-alert-body">
            <div className="anomaly-alert-title">Indexing anomalies detected</div>
            <div className="anomaly-alert-desc">
              Some bids have files but fewer chunks than expected — re-index them to complete indexing.
            </div>
            <div className="anomaly-alert-bids">
              {anomalies.map((b) => (
                <span key={b.bid_id} className="anomaly-alert-bid">
                  {b.bid_id}
                  <span className="anomaly-alert-counts">({b.n_files} files • {b.n_chunks} chunks)</span>
                </span>
              ))}
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            disabled={indexing[anomalies[0].bid_id] === 'indexing'}
            onClick={() => handleReIndex(anomalies[0].bid_id)}
          >
            {indexing[anomalies[0].bid_id] === 'indexing' ? 'Re-indexing…' : 'Re-index'}
          </Button>
        </div>
      )}

      <div className="stats-grid">
        {statCards.map((stat, i) => (
          <Card
            key={i}
            className="metric-card"
            onClick={stat.href ? () => navigate(stat.href as string) : undefined}
            style={{ cursor: stat.href ? 'pointer' : 'default' }}
          >
            <CardContent className="metric-card-content">
              <div className="metric-card-row">
                <div className="metric-info">
                  <p className="metric-label">{stat.label}</p>
                  <p className="metric-value">{stat.value}</p>
                  {stat.context && <span className="metric-context">{stat.context}</span>}
                </div>
                <div className={`metric-icon metric-icon-${stat.color}`}>
                  {(() => {
                    const Icon = stat.icon as ComponentType<{ size?: number }>;
                    return <Icon size={20} />;
                  })()}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="quick-actions-card">
        <CardHeader title="Quick actions" />
        <CardContent>
          <div className="quick-actions">
            <Button variant="primary" size="sm" onClick={() => navigate('/ingest')}>
              <Plus size={16} /> Upload New Bid
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/ask')}>
              <Search size={16} /> Ask a Question
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigate('/search')}>
              <LayoutList size={16} /> Browse Documents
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
            <Search size={16} className="toolbar-search-icon" />
            <Input
              placeholder="Search bids…"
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
                    variant={statusVariant(val as string | null | undefined)}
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
                        variant="outline"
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
