export type SearchMode = 'hybrid' | 'keyword';
export type Span = {
  key: string; versionId: string; unit: 'pages' | 'chars' | 'seconds' | 'file';
  start?: number; end?: number; pages?: { start: number; end: number };
  [key: string]: unknown;
};
export type ReadRequest = { spans: Span[]; include?: ('text' | 'raw')[]; delivery?: 'inline' | 'url' };
export type Passage = {
  span: Span; contentType?: string; text?: string;
  lines?: { start: number; end: number; text: string }[];
  raw?: { url?: string; expiresAt?: string; contentType?: string };
  error?: { code: string; message: string };
};
export type ReadResponse = { results: Passage[]; next: ReadRequest | null };
export type IndexState = 'preparing' | 'sending' | 'queued' | 'indexing' | 'ready' | 'failed' | 'unsupported' | 'unknown';
export type FileIndex = { state: IndexState; error?: string };
export type IndexStatus = { files: Record<string, FileIndex>; counts: Record<IndexState, number> };
export type LibraryFile = {
  id: string; object_key: string; name: string; size: number; content_type: string; created_at: string;
  versionId?: string | null; rank?: number; spans?: Span[]; passages?: Passage[];
};
