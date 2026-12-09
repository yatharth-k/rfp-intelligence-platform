import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowUpRight, ChevronRight, FileStack, LayoutGrid, Menu, MessageSquareText,
  PanelLeftClose, PanelLeftOpen, ScanText, Search, UploadCloud, X,
} from 'lucide-react';
import { useWorkspace } from './Workspace';

const sections = [
  {
    label: 'Workspace',
    items: [
      { path: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
      { path: 'ingest', label: 'Ingest', icon: UploadCloud },
      { path: 'documents', label: 'Documents', icon: FileStack },
    ],
  },
  {
    label: 'Research',
    items: [
      { path: 'search', label: 'Search', icon: Search },
      { path: 'ask', label: 'Ask', icon: MessageSquareText },
      { path: 'extraction', label: 'Extraction', icon: ScanText },
    ],
  },
];

export default function Layout() {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const mobileClose = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const location = useLocation();
  const { health, loading, refresh } = useWorkspace();
  const path = location.pathname.split('/')[1];
  const title = sections.flatMap((section) => section.items).find((item) => item.path === path)?.label;
  const online = health?.status === 'healthy';
  const connection = online ? 'API connected' : loading ? 'Connecting' : 'API unreachable';

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;
    mobileClose.current?.focus();
    const mobileWidth = window.matchMedia('(max-width: 800px)');

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') closeNavigation();
    }
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (!event.matches) setOpen(false);
    }
    mobileWidth.addEventListener('change', closeOnDesktop);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      mobileWidth.removeEventListener('change', closeOnDesktop);
    };
  }, [open]);

  function closeNavigation() {
    setOpen(false);
    requestAnimationFrame(() => mobileTrigger.current?.focus());
  }

  function navigateFromSidebar() {
    if (open) {
      setOpen(false);
      requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
    }
  }

  const SidebarIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div className={'app-shell' + (collapsed ? ' sidebar-collapsed' : '')}>
      <a href="#main-content" className="skip-link">Skip to content</a>
      <aside className={'sidebar' + (open ? ' sidebar-open' : '')} id="workspace-menu">
        <div className="sidebar-heading">
          <Link to="/dashboard" className="brand" aria-label="RFP Intelligence dashboard" onClick={navigateFromSidebar}>
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            <span className="brand-type"><strong>RFP Intelligence</strong><small>Procurement intelligence workspace</small></span>
          </Link>
          <button ref={mobileClose} className="icon-button mobile-only" type="button" onClick={closeNavigation} aria-label="Close navigation">
            <X size={19} aria-hidden="true" />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          {sections.map((section) => (
            <div className="nav-group" key={section.label}>
              <p>{section.label}</p>
              {section.items.map(({ path: item, label, icon: Icon }) => (
                <NavLink key={item} to={'/' + item} end aria-label={label} title={label}
                  className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}
                  onClick={navigateFromSidebar}>
                  <Icon size={17} strokeWidth={1.7} aria-hidden="true" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <span className="app-version" title="Application version">v1.0.0</span>
          <button type="button" className="icon-button sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
            aria-expanded={!collapsed} aria-controls="workspace-menu"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            <SidebarIcon size={17} strokeWidth={1.7} aria-hidden="true" />
          </button>
        </div>
      </aside>
      {open && <button type="button" className="sidebar-overlay" tabIndex={-1} onClick={closeNavigation} aria-label="Close navigation overlay" />}

      <div className="main-shell" inert={open}>
        <header className="topbar">
          <div className="breadcrumbs">
            <button ref={mobileTrigger} className="icon-button mobile-only" type="button" aria-label="Open navigation"
              aria-expanded={open} aria-controls="workspace-menu" onClick={() => setOpen(true)}>
              <Menu size={19} aria-hidden="true" />
            </button>
            <Link to="/dashboard">Workspace</Link>
            <ChevronRight size={13} aria-hidden="true" />
            <span>{title}</span>
          </div>
          <div className="topbar-actions">
            <button className={'connection' + (online ? ' online' : '')} type="button"
              onClick={() => void refresh()} aria-label={connection + '. Check API connection'}>
              <span aria-hidden="true" />{connection}
            </button>
            {path !== 'dashboard' && path !== 'ingest' && (
              <Link className="topbar-upload" to="/ingest">Upload <ArrowUpRight size={14} aria-hidden="true" /></Link>
            )}
          </div>
        </header>
        <main ref={main} id="main-content" className="main-content" tabIndex={-1}><Outlet /></main>
      </div>
    </div>
  );
}
