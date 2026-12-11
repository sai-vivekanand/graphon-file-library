import { completedFiles } from '@/lib/db';
import { BUCKET_ID } from '@/lib/config';
import { failure, json, localOnly } from '@/lib/http';
import { graphonRequest, STORAGE_API_ORIGIN } from '@/lib/graphon-api';
import type { FileIndex, IndexState, IndexStatus } from '@/lib/search-types';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    localOnly(request);
    const files = completedFiles();
    const states: Record<string, FileIndex> = {};
    // Bound concurrency; use each live object's status so a newly uploaded file is
    // never incorrectly inferred to be ready from an eventually consistent summary.
    for (let offset = 0; offset < files.length; offset += 6) {
      await Promise.all(files.slice(offset, offset + 6).map(async file => {
        try {
          const data = await graphonRequest<{ indexing: { state: IndexState; error?: { message: string } | null } | null }>(`buckets/${BUCKET_ID}/objects/${Buffer.from(file.object_key).toString('base64url')}`, undefined, STORAGE_API_ORIGIN);
          states[file.id] = { state: data.indexing?.state ?? 'unknown', ...(data.indexing?.error ? { error: data.indexing.error.message } : {}) };
        } catch { states[file.id] = { state: 'unknown', error: 'Index status is temporarily unavailable. Checking again shortly.' }; }
      }));
    }
    const counts: IndexStatus['counts'] = { preparing: 0, sending: 0, queued: 0, indexing: 0, ready: 0, failed: 0, unsupported: 0, unknown: 0 };
    Object.values(states).forEach(file => counts[file.state]++);
    return json({ files: states, counts });
  } catch (error) { return failure(error); }
}
