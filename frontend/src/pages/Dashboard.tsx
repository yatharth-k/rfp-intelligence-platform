import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, FolderOpen, MessageSquareText, Plus, RefreshCw, ScanText, Search } from 'lucide-react';
import { Button } from '../components/Button';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../components/Workspace';
import { BidStatus, EmptyState, Notice, bidLink, reindexLink } from '../components/WorkspaceUI';

const actions = [
  { to: '/search', icon: Search, title: 'Search documents', detail: 'Find clauses and requirements.' },
  { to: '/ask', icon: MessageSquareText, title: 'Ask a question', detail: 'Review an answer with citations.' },
  { to: '/extraction', icon: ScanText, title: 'Extract fields', detail: 'Review dates, terms, and other key facts.' },
];

export default function Dashboard() {
  const { bids, health, loading, error, refresh } = useWorkspace();
  const [filter, setFilter] = useState('');
  const totals = bids.reduce(
    (total, bid) => ({
      files: total.files + bid.n_files,
      passages: total.passages + bid.n_chunks,
      review: total.review + Number(bid.status === 'needs_reindex'),
    }), { files: 0, passages: 0, review: 0 },
  );
  const matches = bids.filter((bid) => bid.bid_id.toLowerCase().includes(filter.trim().toLowerCase()));
  const metrics = [
    { label: 'Indexed bids', value: bids.length },
    { label: 'Documents', value: totals.files },
    { label: 'Searchable passages', value: totals.passages },
    { label: 'Refresh needed', value: totals.review, needsReview: totals.review > 0 },
  ];

  return (
    <div className="page dashboard">
      <PageHeader title="Dashboard" subtitle="Monitor your bid library and pick up your research." />

      <section className="welcome panel" aria-labelledby="welcome-title">
        <div className="welcome-content">
          <h2 id="welcome-title">Your bid intelligence, in one place.</h2>
          <p>Index bid documents, discover requirements, and verify answers against original source passages.</p>
          <div className="welcome-actions">
            <Link to="/ingest" className="btn btn-primary btn-md"><Plus size={16} aria-hidden="true" /> Upload new bid</Link>
            <Link to="/search" className="btn btn-outline btn-md"><Search size={16} aria-hidden="true" /> Search documents</Link>
          </div>
        </div>
        {health && (
          <div className="research-access">
            <h3>Research access</h3>
            <dl>
              <div><dt>Semantic search</dt><dd>{health.capabilities.semantic ? 'Configured' : 'Setup required'}</dd></div>
              <div><dt>Field extraction</dt><dd>{health.capabilities.extraction ? 'Configured' : 'Setup required'}</dd></div>
            </dl>
          </div>
        )}
      </section>

      <dl className="stats-strip" aria-label="Bid library totals" aria-busy={loading}>
        {metrics.map(({ label, value, needsReview }) => (
          <div key={label} className={needsReview ? 'stat-item stat-review' : 'stat-item'}>
            <dt>{label}</dt>
            <dd className="metric-value">{(loading || error) && !bids.length ? '—' : value.toLocaleString()}</dd>
          </div>
        ))}
      </dl>

      <div className="dashboard-grid">
        <section className="panel bid-library" aria-labelledby="library-title">
          <div className="panel-heading library-heading">
            <div><h2 id="library-title">Bid library</h2><p>Browse indexed bids and their documents.</p></div>
            <div className="library-controls">
              <label className="search-field compact-search">
                <Search size={16} aria-hidden="true" />
                <input aria-label="Filter bids" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search bids" />
              </label>
              <button className="icon-button bordered" type="button" aria-label="Refresh bid library" disabled={loading} onClick={() => void refresh()}>
                <RefreshCw size={16} className={loading ? 'spin' : undefined} aria-hidden="true" />
              </button>
            </div>
          </div>
          {error && <div className="panel-inset"><Notice tone="error">{error}</Notice></div>}
          {matches.length > 0 && (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Indexed bids table">
              <table className="data-table bids-table">
                <thead>
                  <tr><th scope="col">Bid name</th><th scope="col" className="numeric">Documents</th>
                    <th scope="col" className="numeric">Passages</th><th scope="col">Index status</th>
                    <th scope="col" className="row-actions">Actions</th></tr>
                </thead>
                <tbody>
                  {matches.map((bid) => (
                    <tr key={bid.bid_id}>
                      <th scope="row"><Link to={bidLink('/documents', bid.bid_id)} className="bid-name mono">{bid.bid_id}</Link></th>
                      <td className="numeric mono">{bid.n_files.toLocaleString()}</td>
                      <td className="numeric mono">{bid.n_chunks.toLocaleString()}</td>
                      <td><BidStatus status={bid.status} /></td>
                      <td>
                        <div className="row-actions">
                          <Link to={reindexLink(bid.bid_id)} className="icon-button" aria-label={'Reindex ' + bid.bid_id} title={'Reindex ' + bid.bid_id}>
                            <RefreshCw size={15} aria-hidden="true" />
                          </Link>
                          <Link to={bidLink('/documents', bid.bid_id)} className="icon-button" aria-label={'Open ' + bid.bid_id + ' documents'}
                            title={'Open ' + bid.bid_id + ' documents'}>
                            <ArrowUpRight size={16} aria-hidden="true" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {loading && !bids.length && <p className="center-status" role="status"><span className="loading-ring" /> Loading bids…</p>}
          {!loading && !error && !bids.length && (
            <EmptyState icon={<FolderOpen size={21} />} title="Your bid library is empty"
              action={<Link to="/ingest" className="btn btn-primary btn-sm">Add documents <ArrowRight size={15} /></Link>}>
              Upload an RFP or index an existing bid folder.
            </EmptyState>
          )}
          {!loading && bids.length > 0 && !matches.length && (
            <EmptyState icon={<Search size={21} />} title="No bids match that search"
              action={<Button variant="outline" size="sm" onClick={() => setFilter('')}>Clear search</Button>}>
              Try entering a different bid name.
            </EmptyState>
          )}
        </section>

        <section className="panel research-panel" aria-labelledby="research-title">
          <div className="panel-heading"><div><h2 id="research-title">Research tools</h2><p>Work with your indexed documents.</p></div></div>
          <ul className="quick-actions">
            {actions.map(({ to, icon: Icon, title, detail }) => (
              <li key={to}>
                <Link to={to} className="quick-action">
                  <Icon size={18} strokeWidth={1.65} aria-hidden="true" />
                  <span><strong>{title}</strong><small>{detail}</small></span>
                  <ArrowRight size={15} className="quick-arrow" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
