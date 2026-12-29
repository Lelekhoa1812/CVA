import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth-session';
import { readBoundedBytes, readJsonBody } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { parseProfileImportFromFile, parseProfileImportFromText } from '@/lib/profile-import';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const maxDuration = 120;

// Upload limits: a CV is a few hundred KB. Anything near these caps is not a CV, and every byte is parsed in memory and may reach a model.
const MAX_IMPORT_FILE_BYTES = 8 * 1024 * 1024;
const MAX_IMPORT_TEXT_CHARS = 100_000;
const ALLOWED_IMPORT_EXTENSIONS = /\.(pdf|docx)$/i;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized', code: errorCodeFor(401) }, { status: 401 });
  const limited = modelRateLimit(auth.userId, 'import', 10);
  if (limited) return limited;

  let pasted = false;
  try {
    const contentType = req.headers.get('content-type') || '';

    /* Motivation vs Logic:
       Motivation: profile import now needs to support PDF, DOCX, and pasted free-form text without drifting into
       separate parser behavior that returns incompatible shapes.
       Logic: route both multipart file uploads and JSON text payloads through the shared profile-import helpers so
       every import source returns one normalized candidate profile object. */
    if (contentType.includes('application/json')) {
      pasted = true;
      const parsed = await readJsonBody<{ text?: unknown }>(req, { maxBytes: MAX_IMPORT_TEXT_CHARS * 4 });
      if (!parsed.ok) return parsed.response;
      const text = parsed.data.text;
      if (typeof text !== 'string' || !text.trim()) {
        return NextResponse.json({ error: 'No text provided', code: errorCodeFor(400) }, { status: 400 });
      }
      if (text.length > MAX_IMPORT_TEXT_CHARS) {
        return NextResponse.json({ error: 'The text is too long to import.', code: errorCodeFor(413) }, { status: 413 });
      }

      const data = await parseProfileImportFromText(text);
      return NextResponse.json({ data });
    }

    const raw = await readBoundedBytes(req, MAX_IMPORT_FILE_BYTES + 100_000);
    if (!raw) return NextResponse.json({ error: 'The file is too large. The limit is 8 MB.', code: errorCodeFor(413) }, { status: 413 });
    const formData = await new Request('http://localhost/api/ocr', { method: 'POST', headers: { 'content-type': contentType }, body: new Uint8Array(raw) }).formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'No file', code: errorCodeFor(400) }, { status: 400 });
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json({ error: 'The file is too large. The limit is 8 MB.', code: errorCodeFor(413) }, { status: 413 });
    }
    if (!ALLOWED_IMPORT_EXTENSIONS.test(file.name || '')) {
      return NextResponse.json({ error: 'Only PDF and DOCX files can be imported.', code: errorCodeFor(415) }, { status: 415 });
    }

    const data = await parseProfileImportFromFile(file);
    return NextResponse.json({ data });
  } catch (error) {
    // The message can carry model output or CV text, so it is not returned or logged.
    console.error('Profile import failed', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ error: pasted ? 'The text could not be read just now. Your text is still here; please try again in a moment.' : 'The file could not be read. Check it is a text-based PDF or DOCX and try again.', code: errorCodeFor(pasted ? 503 : 500) }, { status: pasted ? 503 : 500 });
  }
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
