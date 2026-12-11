import 'server-only';

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// This app intentionally serves one owner on loopback, without public registration.
// Host and Origin checks also reject DNS rebinding and cross-site browser requests.
export function localOnly(request: Request) {
  const host = request.headers.get('host') ?? '';
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) {
    throw new HttpError(403, 'This library is available only on localhost.');
  }
  const site = request.headers.get('sec-fetch-site');
  if (site === 'cross-site' || site === 'same-site') throw new HttpError(403, 'Cross-site requests are not allowed.');
  const origin = request.headers.get('origin');
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new HttpError(403, 'Cross-site requests are not allowed.');
  }
}

export async function body(request: Request, maxLength = 8192) {
  const text = await request.text();
  if (text.length > maxLength) throw new HttpError(413, 'Request is too large.');
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected object');
    return value as Record<string, unknown>;
  }
  catch { throw new HttpError(400, 'Send valid JSON.'); }
}

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

export function failure(error: unknown) {
  // Never serialize or log SDK exceptions: they may contain signed requests.
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  return json({ error: 'The storage service could not complete this request. Please try again.' }, 502);
}
