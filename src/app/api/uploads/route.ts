import { randomUUID } from 'node:crypto';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { storage } from '@/lib/graphon';
import { db } from '@/lib/db';
import { BUCKET, KEY_PREFIX, MAX_FILE_BYTES, URL_TTL_SECONDS } from '@/lib/config';
import { body, failure, HttpError, json, localOnly } from '@/lib/http';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    localOnly(request);
    const { name, size, contentType } = await body(request);
    if (typeof name !== 'string' || !name.trim() || name.length > 255 || /[\x00-\x1f]/.test(name)) throw new HttpError(400, 'Choose a file with a valid name (up to 255 characters).');
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1 || size > MAX_FILE_BYTES) throw new HttpError(400, 'Choose a nonempty file of up to 100 MB.');
    if (typeof contentType !== 'string' || !/^[\w.+-]+\/[\w.+-]+$/.test(contentType)) throw new HttpError(400, 'The file type is invalid.');
    const id = randomUUID();
    const ext = name.match(/\.[a-zA-Z0-9]{1,12}$/)?.[0].toLowerCase() ?? '';
    const key = `${KEY_PREFIX}${id}${ext}`;
    const url = await getSignedUrl(storage(), new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType, ContentLength: size }), { expiresIn: URL_TTL_SECONDS });
    db().prepare("INSERT INTO files (id, object_key, name, content_type, size, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)").run(id, key, name, contentType, size, new Date().toISOString());
    return json({ id, url, expiresAt: Date.now() + URL_TTL_SECONDS * 1000 });
  } catch (error) { return failure(error); }
}
