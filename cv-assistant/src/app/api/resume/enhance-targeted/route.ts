import { keepOriginalIfInvented } from '@/lib/resume/grounding';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth-session';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { getModel } from '@/lib/ai';
import { buildHighImpactRewritePrompt, normalizeHighImpactBulletOutput } from '@/lib/resume/high-impact-rewrite';
import { reportFailure } from '@/lib/report';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

const requestSchema = z.object({
  itemType: z.enum(['experience', 'project']),
  itemName: z.string().trim().min(1).max(300),
  originalContent: z.string().trim().min(1).max(20_000),
  userPreferences: z.object({ format: z.string().max(40).optional(), modifications: z.string().max(1_000).optional() }),
});

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized', code: errorCodeFor(401) }, { status: 401 });
  const limited = await modelRateLimit(auth.userId, 'resume-rewrite', 60);
  if (limited) return limited;

  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const request = requestSchema.safeParse(parsedBody.data);
  if (!request.success) return NextResponse.json({ error: 'Choose an item with a description to rewrite.', code: errorCodeFor(400) }, { status: 400 });
  const { itemType, itemName, originalContent, userPreferences } = request.data;

  try {
    const model = getModel('hard');
    const prompt = buildHighImpactRewritePrompt({
      itemType,
      itemName,
      originalContent,
      requestedFormat: userPreferences.format,
      userModifications: userPreferences.modifications,
    });

    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.any([req.signal, AbortSignal.timeout(55_000)]) });
    const normalised = normalizeHighImpactBulletOutput(
      res.response.text(),
      originalContent,
      userPreferences.format,
    );
    // The rewrite may not add a number, or put the person in charge of something, unless the original or their own instructions say so.
    const changed = !keepOriginalIfInvented(`${originalContent}\n${userPreferences.modifications || ''}`, normalised, itemName).invented.length;
    return NextResponse.json({ enhancedContent: changed ? normalised : originalContent, changed });
  } catch (error) {
    reportFailure('enhance-targeted', error);
    return NextResponse.json({ error: 'Could not rewrite this right now. Your own words are unchanged. Please try again.', code: errorCodeFor(503) }, { status: 503 });
  }
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
