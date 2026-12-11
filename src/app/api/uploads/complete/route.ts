import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { storage } from '@/lib/graphon';
import { db, fileById } from '@/lib/db';
import { BUCKET } from '@/lib/config';
import { body, failure, HttpError, json, localOnly } from '@/lib/http';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    localOnly(request);
    const { id } = await body(request);
    const file = typeof id === 'string' ? fileById(id) : undefined;
    if (!file) throw new HttpError(404, 'Upload record not found. Select the file and upload again.');
    if (file.status === 'complete') return json({ file });
    const object = await storage().send(new HeadObjectCommand({ Bucket: BUCKET, Key: file.object_key }));
    if (object.ContentLength !== file.size || object.ContentType?.split(';')[0] !== file.content_type) {
      throw new HttpError(409, 'The uploaded file does not match the expected size or type. Upload it again.');
    }
    db().prepare("UPDATE files SET status = 'complete' WHERE id = ?").run(file.id);
    return json({ file: fileById(file.id) });
  } catch (error) { return failure(error); }
}
