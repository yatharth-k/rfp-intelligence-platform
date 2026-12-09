export interface Health {
  status: string;
  capabilities: { semantic: boolean; reranking: boolean; extraction: boolean };
}

export interface Bid {
  bid_id: string;
  n_files: number;
  n_chunks: number;
  status: string;
}

export interface SourceLocation {
  bid_id: string;
  file_name: string;
  chunk_id: string;
  page_start: number;
  page_end: number;
}

export interface SearchResult extends SourceLocation {
  rank: number;
  doc_type: string;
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
  not_found: boolean;
  degraded: boolean;
}

export interface ExtractionSource extends SourceLocation {
  text: string;
  quote: string | null;
}

export interface FieldExtraction {
  value: unknown;
  confidence: number;
  sources: ExtractionSource[];
  status: 'found' | 'not_found' | 'partial' | 'failed';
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

export interface Chunk extends SourceLocation {
  text: string;
  kind: string;
  doc_type: string;
  section: string | null;
  embedded: boolean;
}

export interface IndexResponse {
  bid_id: string;
  files_seen: number;
  files_indexed: number;
  files_unchanged: number;
  files_skipped: number;
  files_failed: number;
  chunks_added: number;
  degraded: boolean;
  warnings: string[];
}
