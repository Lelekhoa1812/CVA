import { keepOriginalIfInvented } from '@/lib/resume/grounding';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth-session';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { getModel } from '@/lib/ai';
import { buildHighImpactRewritePrompt, normalizeHighImpactBulletOutput } from '@/lib/resume/high-impact-rewrite';

const requestSchema = z.object({
  itemType: z.enum(['experience', 'project']),
  itemName: z.string().trim().min(1).max(300),
  originalContent: z.string().trim().min(1).max(20_000),
  userPreferences: z.object({ format: z.string().max(40).optional(), modifications: z.string().max(1_000).optional() }),
});

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const limited = modelRateLimit(auth.userId, 'resume-rewrite', 60);
  if (limited) return limited;

  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const request = requestSchema.safeParse(parsedBody.data);
  if (!request.success) return NextResponse.json({ error: 'Choose an item with a description to rewrite.' }, { status: 400 });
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
    console.error('Targeted rewrite failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Could not rewrite this right now. Your own words are unchanged. Please try again.' }, { status: 503 });
  }
}
