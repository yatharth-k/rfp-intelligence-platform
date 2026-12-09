import axios, { isAxiosError } from 'axios';
import type { AskResponse, Bid, Chunk, Document, ExtractionResponse, Health, IndexResponse, SearchResponse } from './types';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 180_000,
});

export const healthCheck = (signal?: AbortSignal) => api.get<Health>('/health', { signal, timeout: 6_000 });
export const listBids = (signal?: AbortSignal) => api.get<{ bids: Bid[] }>('/bids', { signal });

export const indexDocuments = (bidId: string, force = false) =>
  api.post<IndexResponse>('/index', { bid_id: bidId, force }, { timeout: 600_000 });

export const searchDocuments = (
  query: string, bidIds: string[], topK: number, mode: string, signal?: AbortSignal,
) => api.post<SearchResponse>('/search', { query, bid_ids: bidIds, top_k: topK, mode }, { signal });

export const askQuestion = (
  bidId: string, question: string, topK = 5, mode = 'hybrid', signal?: AbortSignal,
) => api.post<AskResponse>('/ask', { bid_id: bidId, question, top_k: topK, mode }, { signal });

export const extractFields = (bidId: string, signal?: AbortSignal) =>
  api.post<ExtractionResponse>('/extract/' + encodeURIComponent(bidId), undefined, { signal });

export const listDocuments = (bidId: string, signal?: AbortSignal) =>
  api.get<{ documents: Document[] }>('/documents/' + encodeURIComponent(bidId), { signal });

export const getDocumentChunks = (bidId: string, fileName: string, signal?: AbortSignal) =>
  api.get<{ chunks: Chunk[] }>(
    '/chunks/' + encodeURIComponent(bidId) + '/' + encodeURIComponent(fileName), { signal },
  );

export function uploadFiles(bidId: string, files: File[]) {
  const form = new FormData();
  form.append('bid_id', bidId);
  files.forEach((file) => form.append('files', file));
  return api.post<{ saved_files: string[] }>('/upload', form, { timeout: 600_000 });
}

export function errorMessage(error: unknown): string {
  if (isAxiosError(error)) {
    const detail: unknown = error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
      const messages = detail.map((item) => item?.msg).filter((message) => typeof message === 'string');
      if (messages.length) return messages.join('. ');
    }
    if (error.code === 'ECONNABORTED') return 'The request timed out. Try again in a moment.';
    if (!error.response || error.response.status === 502) {
      return 'The API could not be reached. Start the backend and try again.';
    }
    return 'The API could not complete this request. Try again or check the backend log.';
  }
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
