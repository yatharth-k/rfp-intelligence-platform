import axios, { AxiosInstance, isAxiosError } from 'axios';
import type {
  AskResponse,
  Bid,
  Chunk,
  Document,
  ExtractionResponse,
  IndexResponse,
  IngestResponse,
  SearchResponse,
} from './types';

// Use relative URL in development (proxied by Vite), absolute in production
const API_BASE = import.meta.env.DEV ? '' : 'http://localhost:8000';

const api: AxiosInstance = axios.create({
  baseURL: API_BASE,
  timeout: 120000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Health check
export const healthCheck = () => api.get<{ ok?: boolean }>('/health');

// Bids
export const listBids = () => api.get<{ bids: Bid[] }>('/bids');

// Ingest
export const ingestDocuments = (bidId: string, folderPath: string) =>
  api.post<IngestResponse>('/ingest', { bid_id: bidId, folder_path: folderPath });

// Index
export const indexDocuments = (bidId: string, force = false) =>
  api.post<IndexResponse>('/index', { bid_id: bidId, force });

// Search
export const searchDocuments = (
  query: string,
  bidIds: string[] | undefined,
  topK = 5,
  mode = 'hybrid_rerank',
  signal?: AbortSignal,
) =>
  api.post<SearchResponse>('/search', { query, bid_ids: bidIds || [], top_k: topK, mode }, { signal });

// Ask
export const askQuestion = (bidId: string, question: string, topK = 5, mode = 'fusion') =>
  api.post<AskResponse>('/ask', { bid_id: bidId, question, top_k: topK, mode });

// Extract
export const extractFields = (bidId: string) => api.post<ExtractionResponse>(`/extract/${bidId}`);

// Documents
export const listDocuments = (bidId: string) =>
  api.get<{ documents: Document[] }>(`/documents/${bidId}`);
export const getDocumentChunks = (bidId: string, fileName: string) =>
  api.get<{ chunks: Chunk[] }>(`/chunks/${bidId}/${fileName}`);

// Upload
export const uploadFiles = (bidId: string, files: File[]) => {
  const formData = new FormData();
  formData.append('bid_id', bidId);
  files.forEach((file) => formData.append('files', file));
  return api.post('/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

export const isRequestCancelled = (err: unknown): boolean =>
  isAxiosError(err) && (err.code === 'ERR_CANCELED' || err.name === 'CanceledError');

export default api;
