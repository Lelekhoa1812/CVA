import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth-session';
import { readBoundedBytes } from '@/lib/http/json';
import { errorCodeFor } from '@/lib/http/error';
import { notAllowed } from '@/lib/http/method';
import { rateLimit, tooManyRequests } from '@/lib/rate-limit';
import { PART_BYTES, parsePartQuery, storeUploadPart } from '@/lib/upload-parts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// One CV split into parts sends up to three of these. The limit is per signed-in account and does not use the import limit, which counts the whole upload once.
const PART_LIMIT = 30;
const PART_WINDOW_MS = 60_000;

/** One part of a CV upload too big for one request. The body is the raw bytes; uploadId, index and total are query parameters. Nothing is parsed until POST /api/ocr joins the parts. */
export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized', code: errorCodeFor(401) }, { status: 401 });
  const limited = tooManyRequests(await rateLimit(`upload-part:${auth.userId}`, PART_LIMIT, PART_WINDOW_MS));
  if (limited) return limited;

  const part = parsePartQuery(req.nextUrl.searchParams);
  if (!part) return NextResponse.json({ error: 'The upload part is not valid.', code: errorCodeFor(400) }, { status: 400 });

  let data: Buffer | null;
  try {
    data = await readBoundedBytes(req, PART_BYTES);
  } catch {
    return NextResponse.json({ error: 'Could not read the upload part.', code: errorCodeFor(400) }, { status: 400 });
  }
  if (data === null) return NextResponse.json({ error: 'The upload part is too large.', code: errorCodeFor(413) }, { status: 413 });
  if (data.length === 0) return NextResponse.json({ error: 'The upload part is empty.', code: errorCodeFor(400) }, { status: 400 });

  try {
    await storeUploadPart(auth.userId, part, data);
    return NextResponse.json({ ok: true, index: part.index });
  } catch (error) {
    console.error('Upload part failed', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ error: 'The upload part could not be saved. Please try again.', code: errorCodeFor(500) }, { status: 500 });
  }
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
