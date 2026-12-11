import 'server-only';
import { BUCKET_ID } from './config';
import { graphonRequest, readError } from './graphon-api';
import type { Passage, ReadRequest, ReadResponse, Span } from './search-types';

// Graphon requires the original spans unchanged, at most 50 per request.
export async function hydrate(groups: { spans: Span[]; image: boolean }[]) {
  const passages: Passage[] = [];
  const continuations: ReadRequest[] = [];
  for (const group of groups) {
    for (let offset = 0; offset < group.spans.length; offset += 50) {
      const spans = group.spans.slice(offset, offset + 50);
      try {
        const data = await readPassages({ spans, include: group.image ? ['raw'] : ['text'], delivery: 'url' });
        passages.push(...data.results);
        if (data.next) continuations.push(data.next);
      } catch (error) {
        passages.push(...spans.map(span => ({ span, error: { code: 'read_failed', message: readError(error) } })));
      }
    }
  }
  return { passages, continuations };
}
export function readPassages(request: ReadRequest) {
  return graphonRequest<ReadResponse>('read-spans', { ...request, target: BUCKET_ID });
}
