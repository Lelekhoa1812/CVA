import { boundedJson } from "@/lib/http/json";
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withSession } from '@/lib/http/route';
import { renderResumeResponse } from '@/lib/resume/render-response';
import type { ResumeRenderRequest } from '@/lib/resume/pdf-renderer';
import { withAiBudget } from '@/lib/ai';
import { modelRateLimit } from '@/lib/rate-limit';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models/User';
import { runAICoaching, AICoachingUnavailableError, AICoachingValidationError, type ResumeProfile } from '@/lib/resume/ai-coaching';
import { MAX_RESUME_ITEMS } from '@/lib/resume/constants';
import { reportFailure } from '@/lib/report';
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from '@/lib/http/method';

const requestSchema = z.object({
  selectedStyle: z.enum(['style1', 'style2', 'style3', 'style4', 'style5']),
  skills: z.string().max(5_000).optional().default(''),
  selectedProjects: z.array(z.number().int().min(0)).max(100).default([]),
  selectedExperiences: z.array(z.number().int().min(0)).max(100).default([]),
  enhance: z.boolean().optional().default(false),
  stylePreferences: z.object({
    textSize: z.enum(['auto', 'large', 'small']).optional(),
    accentColor: z.enum(['black', 'dark-blue', 'dark-gray', 'crimson', 'dark-green']).optional(),
  }).optional(),
  contentEnhancementData: z.record(z.string(), z.string().max(10_000)).optional().default({}),
  ai_coaching_enabled: z.boolean().optional().default(false),
  job_description: z.string().max(20_000).optional().default(''),
});

export const maxDuration = 120;

export async function POST(req: NextRequest) {
  return withSession(req, async (auth) => {
  const startedAt = Date.now();
  const limited = await modelRateLimit(auth.userId, 'resume', 20);
  if (limited) return limited;

  let body: z.infer<typeof requestSchema>;
  try {
    body = requestSchema.parse(await boundedJson(req));
  } catch {
    return NextResponse.json({ error: 'Invalid resume generation payload.', code: errorCodeFor(400) }, { status: 400 });
  }

  if (
    !body.ai_coaching_enabled &&
    body.selectedProjects.length + body.selectedExperiences.length > MAX_RESUME_ITEMS
  ) {
    return NextResponse.json({ error: `You can include at most ${MAX_RESUME_ITEMS} items across projects and experiences.`, code: errorCodeFor(400) },
      { status: 400 });
  }

  let selectedProjects = body.selectedProjects;
  let selectedExperiences = body.selectedExperiences;
  let contentEnhancementData = body.contentEnhancementData;
  let enhance = body.enhance;
  let untailored = false;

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
    } catch (error) {
      if (error instanceof AICoachingValidationError) {
        return NextResponse.json({ error: error.message, code: errorCodeFor(error.statusCode) }, { status: error.statusCode });
      }
      reportFailure('resume-coaching', error);
      // With the AI out of reach the person still gets a complete resume in their own words, and is told it was not tailored.
      if (error instanceof AICoachingUnavailableError) {
        selectedExperiences = (profile.experiences || []).map((_, index) => index).slice(0, MAX_RESUME_ITEMS);
        selectedProjects = (profile.projects || []).map((_, index) => index).slice(0, MAX_RESUME_ITEMS - selectedExperiences.length);
        enhance = false;
        untailored = true;
      } else
      return NextResponse.json({ error: 'Could not tailor to this job description right now. Please try again.', code: errorCodeFor(500) },
        { status: 500 });
    }
  }

  // Printing itself needs the last few seconds of the route's 120.
  const response = await withAiBudget(Math.max(1, 100_000 - (Date.now() - startedAt)), () => renderResumeResponse(auth.userId, body.selectedStyle, {
    skills: body.skills,
    selectedProjects,
    selectedExperiences,
    enhance,
    stylePreferences: body.stylePreferences,
    contentEnhancementData,
    jobDescription: body.job_description,
    autoFit: body.ai_coaching_enabled,
  } as Partial<ResumeRenderRequest>));
  if (untailored && response.ok) response.headers.set('X-CV-Assistant-Resume-Untailored', 'true');
  return response;
  });
}

export const GET = notAllowed('POST');
export const PUT = notAllowed('POST');
export const PATCH = notAllowed('POST');
export const DELETE = notAllowed('POST');
