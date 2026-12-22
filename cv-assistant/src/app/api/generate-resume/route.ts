import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth-session';
import { withAiBudget } from '@/lib/ai';
import { modelRateLimit } from '@/lib/rate-limit';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models/User';
import { runAICoaching, AICoachingUnavailableError, AICoachingValidationError, type ResumeProfile } from '@/lib/resume/ai-coaching';
import { MAX_RESUME_ITEMS } from '@/lib/resume/constants';

const requestSchema = z.object({
  selectedStyle: z.enum(['style1', 'style2', 'style3', 'style4', 'style5']),
  skills: z.string().max(5_000).optional().default(''),
  selectedProjects: z.array(z.number().int().min(0)).max(100).default([]),
  selectedExperiences: z.array(z.number().int().min(0)).max(100).default([]),
  enhance: z.boolean().optional().default(false),
  qa: z.array(z.object({
    role: z.string().max(40),
    content: z.string().max(5_000),
  })).max(40).optional().default([]),
  stylePreferences: z.any().optional(),
  contentEnhancementData: z.record(z.string(), z.string().max(10_000)).optional().default({}),
  ai_coaching_enabled: z.boolean().optional().default(false),
  job_description: z.string().max(20_000).optional().default(''),
});

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const limited = modelRateLimit(auth.userId, 'resume', 20);
  if (limited) return limited;

  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: 'Invalid resume generation payload.' }, { status: 400 });
  }

  if (
    !body.ai_coaching_enabled &&
    body.selectedProjects.length + body.selectedExperiences.length > MAX_RESUME_ITEMS
  ) {
    return NextResponse.json(
      { error: `You can include at most ${MAX_RESUME_ITEMS} items across projects and experiences.` },
      { status: 400 },
    );
  }

  let selectedProjects = body.selectedProjects;
  let selectedExperiences = body.selectedExperiences;
  let contentEnhancementData = body.contentEnhancementData;
  let enhance = body.enhance;
  let coachingTrace: unknown = null;

  if (body.ai_coaching_enabled) {
    await connectToDatabase();
    const user = await UserModel.findById(auth.userId).lean();
    const profile = (user?.profile || {}) as ResumeProfile;

    try {
      const coachingResult = await withAiBudget(75_000, () => runAICoaching({
        jobDescription: body.job_description,
        profile,
      }));

      selectedProjects = coachingResult.selectedProjects;
      selectedExperiences = coachingResult.selectedExperiences;
      contentEnhancementData = {
        ...body.contentEnhancementData,
        ...coachingResult.contentEnhancementData,
      };
      enhance = false;
      coachingTrace = {
        jdAnalysis: coachingResult.jdAnalysis,
        consultantBoard: coachingResult.consultantBoard,
        atsReview: coachingResult.atsReview,
        selectedEvidenceCount: selectedProjects.length + selectedExperiences.length,
      };
    } catch (error) {
      if (error instanceof AICoachingValidationError) {
        return NextResponse.json({ error: error.message }, { status: error.statusCode });
      }
      if (error instanceof AICoachingUnavailableError) return NextResponse.json({ error: error.message }, { status: 503 });

      console.error('AI Coaching failed:', error);
      return NextResponse.json(
        { error: 'AI Coaching could not analyze this job description right now. Please try again.' },
        { status: 500 },
      );
    }
  }

  const upstream = await fetch(`${req.nextUrl.origin}${req.nextUrl.basePath}/api/resume/${body.selectedStyle}`, {
    method: 'POST',
    // The render step runs in this same deployment; without a limit a stuck render would hold this request open.
    signal: AbortSignal.timeout(100_000),
    headers: {
      'Content-Type': 'application/json',
      cookie: req.headers.get('cookie') || '',
    },
    body: JSON.stringify({
      skills: body.skills,
      selectedProjects,
      selectedExperiences,
      enhance,
      qa: body.qa,
      stylePreferences: body.stylePreferences,
      contentEnhancementData,
      jobDescription: body.job_description,
      autoFit: body.ai_coaching_enabled,
      coachingTrace,
    }),
  });

  if (!upstream.ok) {
    const errorBody = await upstream.text();
    return new NextResponse(errorBody, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
      },
    });
  }

  const pdfBuffer = await upstream.arrayBuffer();
  const headers = new Headers({
    'Content-Type': upstream.headers.get('Content-Type') || 'application/pdf',
    'Content-Disposition': upstream.headers.get('Content-Disposition') || 'inline; filename="resume.pdf"',
  });

  for (const key of [
    'X-CV-Assistant-Resume-Pages',
    'X-CV-Assistant-Resume-ATS-Score',
    'X-CV-Assistant-Resume-Density',
    'X-CV-Assistant-Resume-Selected-Experiences',
    'X-CV-Assistant-Resume-Selected-Projects',
    'X-CV-Assistant-Resume-Times-Style',
    'X-CV-Assistant-Resume-Truncated',
  ]) {
    const value = upstream.headers.get(key);
    if (value) headers.set(key, value);
  }

  return new NextResponse(pdfBuffer, {
    status: 200,
    headers,
  });
}
