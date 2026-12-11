import { completedFiles } from '@/lib/db';
import { body, failure, HttpError, json, localOnly } from '@/lib/http';
import { graphonFailure } from '@/lib/graphon-api';
import { readPassages } from '@/lib/passages';
import type { ReadRequest } from '@/lib/search-types';
export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    localOnly(request);
    const input = await body(request, 65536);
    const allowed = new Set(completedFiles().map(file => file.object_key));
    const spans = input.spans;
    if (!Array.isArray(spans) || !spans.length || spans.length > 50 || spans.some(span => !span || !allowed.has(span.key) || typeof span.versionId !== 'string' || !['pages', 'chars', 'seconds', 'file'].includes(span.unit))) {
      throw new HttpError(400, 'Invalid passage request. Run the search again.');
    }
    if (input.include !== undefined && (!Array.isArray(input.include) || input.include.some(part => !['text', 'raw'].includes(part)))) throw new HttpError(400, 'Invalid passage format.');
    const data = await readPassages({ spans, include: input.include as ReadRequest['include'], delivery: 'url' });
    return json(data);
  } catch (error) { return graphonFailure(error) ?? failure(error); }
}
