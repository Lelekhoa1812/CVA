import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { buildAtsReport, jobKeywords, profileText } from "@/lib/jobs/ats-report";
import { pdfText } from "@/lib/jobs/pdf-text";
import { UserModel } from "@/lib/models/User";
import { modelRateLimit } from "@/lib/rate-limit";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const schema = z.object({ jobText: z.string().trim().min(80).max(40_000), pdf: z.string().max(4_000_000).optional() });

/** Compares one resume (or, without one, the whole profile) with a job advert. */
export const POST = (req: NextRequest) => withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "ats", 20);
  if (limited) return limited;
  const body = await readJsonBody(req, { maxBytes: 4_300_000 });
  if (!body.ok) return body.response;
  const parsed = schema.safeParse(body.data);
  if (!parsed.success) return badRequest("Paste the full job description first.");
  const user = await UserModel.findById(auth.userId).select("profile").lean();
  const profile = profileText(user?.profile);
  let resumeText = profile;
  if (parsed.data.pdf) {
    try {
      resumeText = await pdfText(new Uint8Array(Buffer.from(parsed.data.pdf, "base64")));
    } catch {
      return badRequest("That PDF could not be read.");
    }
  }
  return NextResponse.json({ report: buildAtsReport({ ...(await jobKeywords(parsed.data.jobText, req.signal)), resumeText, profileText: profile }) });
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
