import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth-session';
import { readJsonBody } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { cleanPdfText, pdfErrorResponse } from '@/lib/resume/pdf-text';
import { connectToDatabase } from '@/lib/db';
import { UserModel, type Profile as DbProfile } from '@/lib/models/User';
import { getCoverLetterContactDetails } from '@/lib/cover-letter';
import { extractLetterParagraphs, renderWithCompressionFallback, toFilenameFragment } from '@/lib/resume/cover-letter-pdf';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized', code: errorCodeFor(401) }, { status: 401 });

  const limited = await modelRateLimit(auth.userId, 'pdf', 20);
  if (limited) return limited;
  const parsedBody = await readJsonBody<{ coverLetter?: unknown; company?: unknown }>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.data;
  const coverLetter = typeof body?.coverLetter === 'string' ? cleanPdfText(body.coverLetter).trim() : '';
  const company = typeof body?.company === 'string' ? cleanPdfText(body.company).trim().slice(0, 200) : '';

  if (!coverLetter) {
    return NextResponse.json({ error: 'Missing coverLetter', code: errorCodeFor(400) }, { status: 400 });
  }
  if (coverLetter.length > 30_000) {
    return NextResponse.json({ error: 'The cover letter is too long to export.', code: errorCodeFor(413) }, { status: 413 });
  }

  await connectToDatabase();
  const user = await UserModel.findById(auth.userId).lean();
  const profile = user?.profile as DbProfile | undefined;
  const contactDetails = getCoverLetterContactDetails(profile);
  const paragraphs = extractLetterParagraphs({ coverLetter, company, profile: contactDetails });
  const formattedDate = new Intl.DateTimeFormat('en-AU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Australia/Melbourne',
  }).format(new Date());

  let rendered: Awaited<ReturnType<typeof renderWithCompressionFallback>>;
  try {
    rendered = await renderWithCompressionFallback({ coverLetter, company, contactDetails, paragraphs, formattedDate });
  } catch (error) {
    return pdfErrorResponse(error);
  }
  const { bytes, compressed, presetName, withinLimit } = rendered;

  const filename = `${company ? `${toFilenameFragment(company)}-` : ''}cover-letter.pdf`;

  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-CV-Assistant-PDF-Size': String(bytes.length),
      'X-CV-Assistant-Compressed': compressed ? 'true' : 'false',
      'X-CV-Assistant-PDF-Preset': presetName,
      'X-CV-Assistant-Within-512KB': withinLimit ? 'true' : 'false',
    },
  });
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
