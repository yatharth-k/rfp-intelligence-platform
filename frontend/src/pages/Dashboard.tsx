import { ComponentType, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Database, Search, HelpCircle, AlertCircle } from 'lucide-react';
import { Card, CardHeader, CardContent } from '../components/Card';
import { Button } from '../components/Button';
import { Table } from '../components/Table';
import { listBids, ingestDocuments, indexDocuments } from '../api';
import type { Bid } from '../types';

interface StatCard {
  label: string;
  value: number;
  icon: ComponentType;
  color: string;
}

export default function Dashboard() {
  const navigate = useNavigate();
  const [bids, setBids] = useState<Bid[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [indexing, setIndexing] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetchBids();
  }, []);

  const fetchBids = async () => {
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
  };

  const handleIngestAndIndex = async (bidId: string) => {
    setIngesting(true);
    setIndexing((prev) => ({ ...prev, [bidId]: true }));
    try {
      const ingestRes = await ingestDocuments(bidId, `data/${bidId}`);
      const indexRes = await indexDocuments(bidId);
      await fetchBids();
      alert(
        `Successfully ingested ${ingestRes.data.files_parsed ?? 0} files and indexed ${indexRes.data.chunks_added ?? 0} chunks!`,
      );
    } catch (err) {
      alert(`Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIngesting(false);
      setIndexing((prev) => ({ ...prev, [bidId]: false }));
    }
  };

  const statCards: StatCard[] = [
    { label: 'Total Bids', value: bids.length, icon: FileText, color: 'var(--accent)' },
    {
      label: 'Indexed',
      value: bids.filter((b) => (b.n_chunks ?? 0) > 0).length,
      icon: Database,
      color: 'var(--success)',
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

      <div className="stats-grid">
        {statCards.map((stat, i) => (
          <Card key={i} className="stat-card">
            <CardContent style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div className="stat-icon" style={{ color: stat.color }}>
                {(() => {
                  const Icon = stat.icon as ComponentType<{ size?: number }>;
                  return <Icon size={24} />;
                })()}
              </div>
              <div>
                <p className="stat-value">{stat.value}</p>
                <p className="stat-label">{stat.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="bids-table-card">
        <CardHeader
          title="Bids"
          subtitle={`${bids.length} bid${bids.length !== 1 ? 's' : ''} found`}
        />
        <CardContent>
          <Table
            columns={[
              { key: 'bid_id', header: 'Bid ID', width: '150px' },
              { key: 'n_files', header: 'Files', width: '80px', align: 'center' },
              { key: 'n_chunks', header: 'Chunks', width: '80px', align: 'center' },
              {
                key: 'status',
                header: 'Status',
                width: '120px',
                align: 'center',
                render: (val) => (
                  <span
                    className={`badge ${(val as string) === 'indexed' ? 'badge-success' : 'badge-warning'}`}
                  >
                    {String(val ?? 'pending')}
                  </span>
                ),
              },
              {
                key: 'actions',
                header: 'Actions',
                width: '200px',
                render: (_val, row) => (
                  <div className="action-buttons">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => navigate(`/documents?bid=${row.bid_id as string}`)}
                    >
                      View
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={ingesting || indexing[row.bid_id as string]}
                      onClick={() => handleIngestAndIndex(row.bid_id as string)}
                    >
                      Re-index
                    </Button>
                  </div>
                ),
              },
            ]}
            data={bids}
            loading={loading}
            emptyMessage="No bids indexed yet. Go to Ingest to add documents."
            keyExtractor={(row) => row.bid_id as string}
          />
        </CardContent>
      </Card>
    </div>
  );
}
