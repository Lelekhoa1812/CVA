import { keepOriginalIfFiguresInvented } from '@/lib/resume/grounding';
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
  const { content, contentType, qaContext } = parsedBody.data;
  if (!content || typeof content !== 'string' || content.length > 30_000) {
    return NextResponse.json({ error: 'Invalid content' }, { status: 400 });
  }

  const model = getModel('easy');
  const prompt = `Enhance and expand this ${contentType} content to be approximately 50% longer while adding more context, achievements, and professional details.

Rules:
- Expand on existing achievements with more context
- Add relevant technical details and methodologies
- Include team dynamics and collaboration aspects
- Enhance with industry-specific terminology
- Maintain professional tone and ATS-friendliness
- Keep bullet points impactful and well-structured
- Use the Q&A context to inform enhancements: ${qaContext || 'No additional context provided'}

Original content:
${content}

Return only the enhanced content, no explanations.`;

  try {
    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.timeout(55_000) });
    const raw = res.response.text().trim();
    // The rewrite may not add a number that neither the original nor the user's own answers contain.
    const enhanced = keepOriginalIfFiguresInvented(`${content}\n${qaContext || ''}`, raw).invented.length ? content : raw;
    
    return NextResponse.json({ 
      enhancedContent: enhanced,
      originalLength: content.length,
      enhancedLength: enhanced.length,
      expansionPercentage: Math.round(((enhanced.length - content.length) / content.length) * 100)
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to enhance content' }, { status: 500 });
  }
}
