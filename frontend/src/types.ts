export interface Bid {
  bid_id: string;
  n_files: number;
  n_chunks: number;
  status?: string | null;
}

export interface SearchResult {
  rank: number;
  chunk_id: string;
  file_name: string;
  doc_type: string;
  page_start: number;
  page_end: number;
  section: string | null;
  kind: string;
  text: string;
  score: number | null;
}

export interface SearchResponse {
  query: string;
  results: SearchResult[];
  total_count: number;
  degraded: boolean;
}

export interface AskResponse {
  bid_id: string;
  question: string;
  answer: string;
  confidence: number;
  sources: SearchResult[];
  question_type: string;
}

export interface FieldExtraction {
  value: unknown;
  confidence: number;
  sources: string[];
  status: string;
  notes: string;
}

export interface ExtractionResponse {
  bid_id: string;
  status: string;
  validation: { passed: number; failed: number; not_found: number };
  fields: Record<string, FieldExtraction>;
}

export interface Document {
  file_name: string;
  doc_type: string;
  chunk_count: number;
  page_count: number;
  addendum_number: number | null;
}

export interface Chunk {
  chunk_id: string;
  text: string;
  page_start: number;
  page_end: number;
  kind: string;
  section: string | null;
  embedded: boolean;
}

export interface IngestResponse {
  bid_id?: string;
  files_parsed?: number;
  ok_count?: number;
  partial_count?: number;
  failed_count?: number;
  skipped_count?: number;
  total_pages?: number;
  warnings?: string[];
}

export interface IndexResponse {
  bid_id?: string;
  files_indexed?: number;
  chunks_added?: number;
  embedding_calls?: number;
  cache_hits?: number;
  duration_seconds?: number;
}
