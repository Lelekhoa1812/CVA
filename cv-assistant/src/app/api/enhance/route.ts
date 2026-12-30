import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth-session';
import { readJsonBody, type JsonObject } from '@/lib/http/json';
import { modelRateLimit } from '@/lib/rate-limit';
import { getModel } from '@/lib/ai';
import { keepOriginalIfInvented } from '@/lib/resume/grounding';
import { buildHighImpactRewritePrompt, normalizeHighImpactBulletOutput } from '@/lib/resume/high-impact-rewrite';
import {
  buildTextSectionPrompt,
  hasTextSectionExploreEvidence,
  normalizeTextSectionOutput,
  type TextSectionExploreContext,
} from '@/lib/resume/text-section-prompts';
import { reportFailure } from '@/lib/report';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: 'Unauthorized', code: errorCodeFor(401) }, { status: 401 });
  const limited = await modelRateLimit(auth.userId, 'enhance', 60);
  if (limited) return limited;
  
  const parsedBody = await readJsonBody<JsonObject>(req, { maxBytes: 200_000 });
  if (!parsedBody.ok) return parsedBody.response;
  const {
    type,
    name,
    description,
    mode,
    context,
  }: {
    type?: string;
    name?: string;
    description?: string;
    mode?: 'enhance' | 'explore';
    context?: TextSectionExploreContext;
  } = parsedBody.data;

  if (!type || !name) {
    return NextResponse.json({ error: 'Missing required fields', code: errorCodeFor(400) }, { status: 400 });
  }

  try {
    const model = getModel('hard');
    if (type === 'skills' || type === 'profile') {
      const textSectionMode = mode === 'explore' ? 'explore' : 'enhance';

      if (textSectionMode === 'explore' && !hasTextSectionExploreEvidence(context)) {
        return NextResponse.json({ error: 'Missing education, project, or experience context', code: errorCodeFor(400) }, { status: 400 });
      }

      if (textSectionMode === 'enhance' && !description) {
        return NextResponse.json({ error: 'Missing required fields', code: errorCodeFor(400) }, { status: 400 });
      }

      const prompt = buildTextSectionPrompt({
        type,
        content: description,
        mode: textSectionMode,
        context,
      });
      const res = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        signal: AbortSignal.timeout(55_000),
      });

      const enhancedDescription = normalizeTextSectionOutput(
        res.response.text(),
        description?.trim() || '',
      );

      return NextResponse.json({
        enhancedDescription,
        message: `${type} content ${textSectionMode === 'explore' ? 'generated' : 'enhanced'} successfully`
      });
    }

    if (!description) {
      return NextResponse.json({ error: 'Missing required fields', code: errorCodeFor(400) }, { status: 400 });
    }

    const prompt = buildHighImpactRewritePrompt({
      itemType: type,
      itemName: name,
      originalContent: description,
    });

    const res = await model.generateContent({ 
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      signal: AbortSignal.timeout(55_000),
    });
    
    const enhancedDescription = normalizeHighImpactBulletOutput(
      res.response.text(),
      description,
    );
    
    if (keepOriginalIfInvented(`${name}\n${description}`, enhancedDescription).invented.length) {
      return NextResponse.json({ enhancedDescription: description, unchanged: true, message: 'The rewrite added something your text does not say, so your wording was kept.' });
    }
    return NextResponse.json({ 
      enhancedDescription,
      message: `${type} description enhanced successfully`
    });
    
  } catch (error) {
    reportFailure('enhance', error);
    return NextResponse.json({ 
      error: 'Failed to enhance description', code: errorCodeFor(500) 
    }, { status: 500 });
  }
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
