import { keepOriginalIfFiguresInvented } from '@/lib/resume/grounding';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthFromCookies } from '@/lib/auth';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { getModel } from '@/lib/ai';
import { buildHighImpactRewritePrompt, normalizeHighImpactBulletOutput } from '@/lib/resume/high-impact-rewrite';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const limited = modelRateLimit(auth.userId, 'resume', 60);
  if (limited) return limited;

  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const { itemType, itemName, originalContent, userPreferences } = parsedBody.data;
  
  if (!itemType || !itemName || !originalContent || !userPreferences) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
  }

  try {
    const model = getModel('hard');
    const prompt = buildHighImpactRewritePrompt({
      itemType,
      itemName,
      originalContent,
      requestedFormat: userPreferences.format,
      userModifications: userPreferences.modifications,
    });

    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.timeout(55_000) });
    const normalised = normalizeHighImpactBulletOutput(
      res.response.text(),
      originalContent,
      userPreferences.format,
    );
    // The rewrite may not add a number that neither the original nor the user's own instructions contain.
    const enhancedContent = keepOriginalIfFiguresInvented(`${originalContent}\n${String(userPreferences.modifications || '')}`, normalised).invented.length ? originalContent : normalised;
    
    return NextResponse.json({ 
      enhancedContent,
      itemType,
      itemName,
      originalLength: originalContent.length,
      enhancedLength: enhancedContent.length
    });
    
  } catch (error) {
    console.error('Targeted enhancement failed:', error);
    return NextResponse.json({ 
      error: 'Failed to enhance content',
      fallback: originalContent // Return original content as fallback
    }, { status: 500 });
  }
}
