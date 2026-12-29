import { NextResponse } from 'next/server';
import { pdfErrorResponse } from '@/lib/resume/pdf-text';
import { connectToDatabase } from '@/lib/db';
import { UserModel } from '@/lib/models/User';
import { MAX_RESUME_ITEMS } from '@/lib/resume/constants';
import { renderResumePdf, type ResumePdfProfile, type ResumeRenderRequest } from '@/lib/resume/pdf-renderer';
import { errorCodeFor } from "@/lib/http/error";

export type ResumeTemplate = Parameters<typeof renderResumePdf>[0]['template'];

/** Prints a Resume Lab resume for one account and answers with the PDF, or with a message the page can show. */
export async function renderResumeResponse(userId: string, template: ResumeTemplate, body: Partial<ResumeRenderRequest>): Promise<Response> {
  const selectedProjects = Array.isArray(body?.selectedProjects) ? body.selectedProjects.filter(Number.isInteger) : [];
  const selectedExperiences = Array.isArray(body?.selectedExperiences) ? body.selectedExperiences.filter(Number.isInteger) : [];

  if (selectedProjects.length + selectedExperiences.length === 0) {
    return NextResponse.json({ error: 'Please select at least one project or experience', code: errorCodeFor(400) }, { status: 400 });
  }

  if (selectedProjects.length + selectedExperiences.length > MAX_RESUME_ITEMS) {
    return NextResponse.json({ error: 'Too many items selected', code: errorCodeFor(400) }, { status: 400 });
  }

  await connectToDatabase();
  const user = await UserModel.findById(userId).lean();
  const profile = (user?.profile || {}) as ResumePdfProfile;

  const result = await renderResumePdf({
    template,
    profile,
    request: {
      ...(body || {}),
      paper: undefined,
      selectedProjects,
      selectedExperiences,
      skills: typeof body?.skills === 'string' ? body.skills : '',
      contentEnhancementData: body?.contentEnhancementData || {},
    },
  }).catch((error: unknown) => pdfErrorResponse(error));
  if (result instanceof Response) return result;

  return new NextResponse(Buffer.from(result.bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'inline; filename="resume.pdf"',
      'X-CV-Assistant-Resume-Pages': String(result.telemetry.pageCount),
      'X-CV-Assistant-Resume-ATS-Score': String(result.telemetry.atsScore),
      'X-CV-Assistant-Resume-Density': result.telemetry.density,
      'X-CV-Assistant-Resume-Selected-Experiences': String(result.telemetry.selectedExperiences),
      'X-CV-Assistant-Resume-Selected-Projects': String(result.telemetry.selectedProjects),
      'X-CV-Assistant-Resume-Requested-Experiences': String(selectedExperiences.length),
      'X-CV-Assistant-Resume-Requested-Projects': String(selectedProjects.length),
      'X-CV-Assistant-Resume-Times-Style': result.telemetry.usingTimes ? 'true' : 'fallback',
      'X-CV-Assistant-Resume-Truncated': result.telemetry.truncatedToTwoPages ? 'true' : 'false',
      // Job titles can be in any script, and a header carries ASCII only.
      'X-CV-Assistant-Resume-Left-Out': encodeURIComponent(result.telemetry.leftOut.toWellFormed()),
    },
  });
}
