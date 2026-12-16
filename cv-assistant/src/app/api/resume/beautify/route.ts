import { NextRequest, NextResponse } from 'next/server';
import { getAuthFromCookies } from '@/lib/auth';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { dataBlock } from '@/lib/prompt-data';
import { getModel } from '@/lib/ai';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = getAuthFromCookies(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const limited = modelRateLimit(auth.userId, 'resume', 60);
  if (limited) return limited;

  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const { content, contentType, stylePreferences } = parsedBody.data;
  if (!content || typeof content !== 'string' || content.length > 30_000) {
    return NextResponse.json({ error: 'Invalid content' }, { status: 400 });
  }

  const model = getModel('hard');
  const prompt = `Rewrite the following ${contentType} content by PRESERVING all original facts and wording as much as possible and ONLY INSERTING Markdown emphasis markers:

STRICT RULES:
- Do NOT add new facts.
- Do NOT remove existing facts.
- Do NOT change names, dates, companies, metrics, or technologies.
- Do NOT hallucinate.
- Keep original bullet structure and order.
- You may split long lines into multiple bullets if absolutely necessary, but keep wording.
- Only add Markdown emphasis: use **bold** for key achievements, metrics, and impact; use *italic* for technologies/tools/methodologies.
- Return ONLY the Markdown content, no commentary.

Style preferences: ${JSON.stringify(stylePreferences)}

${dataBlock('Original content', content, 30_000)}`;

  try {
    const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.timeout(55_000) });
    const raw = res.response.text().trim();
    // The rewrite may only add ** and * emphasis markers. If anything else changed, the original text is kept so no invented fact reaches the resume.
    const plain = (value: string) => value.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
    const formatted = plain(raw) === plain(content) ? raw : content;
    
    return NextResponse.json({ 
      formattedContent: formatted,
      hasMarkdown: formatted.includes('**') || formatted.includes('*')
    });
  } catch (error) {
    return NextResponse.json({ error: 'Failed to beautify content' }, { status: 500 });
  }
}
