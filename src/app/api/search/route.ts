import { completedFiles } from '@/lib/db';
import { BUCKET_ID, KEY_PREFIX } from '@/lib/config';
import { body, failure, HttpError, json, localOnly } from '@/lib/http';
import { graphonFailure, graphonRequest } from '@/lib/graphon-api';
import { hydrate } from '@/lib/passages';
import type { Span } from '@/lib/search-types';
export const runtime = 'nodejs';

type Result = { key: string; versionId: string | null; contentType: string; rank: number; spans: Span[] };
export async function POST(request: Request) {
  try {
    localOnly(request);
    const { query, mode = 'hybrid', cursor } = await body(request);
    if (typeof query !== 'string' || !query.trim() || query.length > 2000) throw new HttpError(400, 'Enter a search of 1–2,000 characters.');
    if (mode !== 'hybrid' && mode !== 'keyword') throw new HttpError(400, 'Choose Hybrid or Keyword search.');
    if (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 6000)) throw new HttpError(400, 'Invalid search cursor.');
    const data = await graphonRequest<{ results: Result[]; nextCursor: string | null; warnings?: { code: string; message: string }[] }>('search', {
      target: BUCKET_ID, query: query.trim(), mode, resultType: 'object', limit: 10,
      paths: { include: [KEY_PREFIX] }, ...(cursor ? { cursor } : {}),
    });
    const byKey = new Map(completedFiles().map(file => [file.object_key, file]));
    const results = data.results.filter(result => byKey.has(result.key));
    const textSpans = results.filter(result => !result.contentType.startsWith('image/')).flatMap(result => result.spans);
    const imageSpans = results.filter(result => result.contentType.startsWith('image/')).flatMap(result => result.spans);
    const { passages, continuations } = await hydrate([{ spans: textSpans, image: false }, { spans: imageSpans, image: true }]);
    return json({
      files: results.map(result => ({ ...byKey.get(result.key)!, content_type: result.contentType, versionId: result.versionId, rank: result.rank, spans: result.spans,
        passages: passages.filter(passage => passage.span.key === result.key && passage.span.versionId === result.versionId),
      })), continuations, nextCursor: data.nextCursor,
      warnings: (data.warnings ?? []).map(warning => warning.code === 'index_empty'
        ? 'There is nothing to search yet. Files that are still indexing will appear when ready.'
        : warning.code === 'index_failed' ? 'No file in this bucket could be indexed. Check the file status messages below.' : warning.message),
      warningCodes: (data.warnings ?? []).map(warning => warning.code),
    });
  } catch (error) { return graphonFailure(error) ?? failure(error); }
}
