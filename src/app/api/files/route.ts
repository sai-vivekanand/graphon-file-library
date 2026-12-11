import { completedFiles } from '@/lib/db';
import { failure, json, localOnly } from '@/lib/http';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  try { localOnly(request); return json({ files: completedFiles() }); }
  catch (error) { return failure(error); }
}
