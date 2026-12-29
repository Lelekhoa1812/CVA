import { isValidObjectId } from "mongoose";
import { NextResponse, type NextRequest } from "next/server";
import type { AuthTokenPayload } from "@/lib/auth";
import { getSession } from "@/lib/auth-session";
import { connectToDatabase } from "@/lib/db";
import { AutoApplyApplicationDraftModel } from "@/lib/models/AutoApplyApplicationDraft";
import { AutoApplyJobCandidateModel } from "@/lib/models/AutoApplyJobCandidate";
import { AutoApplySessionModel } from "@/lib/models/AutoApplySession";
import { errorCodeFor } from "@/lib/http/error";

export async function requireAutoApplyAuth(req: NextRequest): Promise<AuthTokenPayload | NextResponse> {
  const auth = await getSession(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized", code: errorCodeFor(401) }, { status: 401 });
  return auth;
}

export async function loadOwnedSession(userId: string, sessionId: string) {
  if (!isValidObjectId(sessionId)) return null;
  await connectToDatabase();
  return AutoApplySessionModel.findOne({ _id: sessionId, userId });
}

export async function loadOwnedJob(userId: string, jobId: string) {
  if (!isValidObjectId(jobId)) return null;
  await connectToDatabase();
  return AutoApplyJobCandidateModel.findOne({ _id: jobId, userId });
}

export async function loadOwnedDraft(userId: string, applicationId: string) {
  if (!isValidObjectId(applicationId)) return null;
  await connectToDatabase();
  return AutoApplyApplicationDraftModel.findOne({ _id: applicationId, userId });
}

export function isAuthPayload(value: AuthTokenPayload | NextResponse): value is AuthTokenPayload {
  return !(value instanceof NextResponse);
}

export async function loadOwnedDraftByJob(userId: string, jobId: string) {
  await connectToDatabase();
  return AutoApplyApplicationDraftModel.findOne({ jobCandidateId: jobId, userId });
}
