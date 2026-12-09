import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { errorMessage, healthCheck, listBids } from '../api';
import type { Bid, Health } from '../types';

interface WorkspaceState {
  bids: Bid[];
  health: Health | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceState | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [bids, setBids] = useState<Bid[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const currentRequest = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    currentRequest.current?.abort();
    const request = new AbortController();
    currentRequest.current = request;
    setLoading(true);
    setError(null);

    const healthResult = healthCheck(request.signal).then(
      ({ data }) => { if (!request.signal.aborted) setHealth(data); },
      () => { if (!request.signal.aborted) setHealth(null); },
    );
    try {
      const { data } = await listBids(request.signal);
      if (!request.signal.aborted) setBids(data.bids);
    } catch (failure) {
      if (!request.signal.aborted) setError(errorMessage(failure));
    } finally {
      await healthResult;
      if (!request.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => currentRequest.current?.abort();
  }, [refresh]);

  return (
    <WorkspaceContext.Provider value={{ bids, health, loading, error, refresh }}>
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const state = useContext(WorkspaceContext);
  if (!state) throw new Error('The workspace provider is missing.');
  return state;
}
