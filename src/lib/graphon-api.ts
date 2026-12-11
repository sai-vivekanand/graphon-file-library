import 'server-only';
import { apiKey } from './graphon';
import { GRAPHON_API_ORIGIN, WORKSPACE_ID } from './config';
import { HttpError } from './http';

export const STORAGE_API_ORIGIN = 'https://storage.graphon.sh';
export class GraphonError extends HttpError {
  constructor(status: number, message: string, public code: string, public retryable: boolean, public retryAfter: number) { super(status, message); }
}
export async function graphonRequest<T>(path: string, payload?: unknown, origin = GRAPHON_API_ORIGIN, attempt = 0): Promise<T> {
  const response = await fetch(`${origin}/v1/workspaces/${WORKSPACE_ID}/${path}`, {
    method: payload === undefined ? 'GET' : 'POST', cache: 'no-store', signal: AbortSignal.timeout(30000),
    headers: { authorization: `Bearer ${apiKey()}`, ...(payload === undefined ? {} : { 'content-type': 'application/json' }) },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (response.ok) return response.json() as Promise<T>;
  const data = await response.json().catch(() => ({}));
  const error = data.error ?? data;
  const code = typeof error.code === 'string' ? error.code : 'upstream_error';
  const retryHeader = response.headers.get('retry-after');
  const seconds = retryHeader && /^\d+(\.\d+)?$/.test(retryHeader) ? Number(retryHeader) : retryHeader ? (Date.parse(retryHeader) - Date.now()) / 1000 : 2;
  const retryAfter = Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 2;
  const retryable = code !== 'indexing_disabled' && (code === 'index_not_ready' || error.retryable === true);
  if (retryable && attempt < 2) {
    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
    return graphonRequest<T>(path, payload, origin, attempt + 1);
  }
  const message = code === 'indexing_disabled' ? 'This bucket cannot be searched because indexing is disabled.'
    : code === 'index_not_ready' ? 'Files are still indexing. Search will retry shortly.'
    : code.includes('cursor') ? 'These search results have expired. Run your search again.'
    : 'Graphon could not complete this request. Please try again.';
  throw new GraphonError(response.status, message, code, retryable, retryAfter);
}
export function graphonFailure(error: unknown) {
  if (!(error instanceof GraphonError)) return null;
  return new Response(JSON.stringify({ error: error.message, code: error.code, retryable: error.retryable, retryAfter: error.retryAfter }), {
    status: error.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': String(error.retryAfter) },
  });
}
export function readError(error: unknown) {
  return error instanceof GraphonError ? error.message : 'This passage could not be loaded. Run the search again to retry.';
}
