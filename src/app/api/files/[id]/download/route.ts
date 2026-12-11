import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { storage } from '@/lib/graphon';
import { fileById } from '@/lib/db';
import { BUCKET, URL_TTL_SECONDS } from '@/lib/config';
import { body, failure, HttpError, json, localOnly } from '@/lib/http';
export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    localOnly(request);
    const file = fileById((await params).id);
    if (!file || file.status !== 'complete') throw new HttpError(404, 'This file is not in your library.');
    const { versionId } = await body(request);
    if (versionId === null) throw new HttpError(410, 'This matched file version no longer exists.');
    if (versionId !== undefined && (typeof versionId !== 'string' || !/^ver_[a-zA-Z0-9-]+$/.test(versionId))) throw new HttpError(400, 'Invalid file version.');
    const url = await getSignedUrl(storage(), new GetObjectCommand({ Bucket: BUCKET, Key: file.object_key, ...(versionId ? { VersionId: versionId } : {}) }), { expiresIn: URL_TTL_SECONDS });
    return json({ url, expiresAt: Date.now() + URL_TTL_SECONDS * 1000 });
  } catch (error) { return failure(error); }
}
