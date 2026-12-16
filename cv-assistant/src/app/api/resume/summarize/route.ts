import { NextRequest, NextResponse } from 'next/server';
import { getAuthFromCookies } from '@/lib/auth';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { getModel } from '@/lib/ai';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const limited = modelRateLimit(auth.userId, 'resume', 60);
  if (limited) return limited;

  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const { content, contentType } = parsedBody.data;
  if (!content || typeof content !== 'string' || content.length > 30_000) {
    return NextResponse.json({ error: 'Invalid content' }, { status: 400 });
  }

  const model = getModel('easy');
  const prompt = `Summarize this ${contentType} content to be approximately 50% shorter while maintaining all key achievements, metrics, and important details.

Rules:
- Keep quantified achievements (numbers, percentages, metrics)
- Preserve technologies and tools mentioned
- Maintain professional tone
- Focus on impact and results
- Remove redundant or less important details
- Keep bullet points concise and impactful

Original content:
${content}

Return only the summarized content, no explanations.`;

  try {
    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.timeout(55_000) });
    const summarized = res.response.text().trim();
    
    return NextResponse.json({ 
      summarizedContent: summarized,
      originalLength: content.length,
      summarizedLength: summarized.length,
      reductionPercentage: Math.round(((content.length - summarized.length) / content.length) * 100)
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to summarize content' }, { status: 500 });
  }
}
