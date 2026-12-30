import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { MAX_ANSWER_CHARS, reviewAnswer } from "@/lib/jobs/interview-practice";
import { findJob } from "@/lib/jobs/tracker";
import { InterviewPrepModel } from "@/lib/models/InterviewPrep";
import { UserModel, type Profile } from "@/lib/models/User";
import { modelRateLimit } from "@/lib/rate-limit";
import { reportFailure } from "@/lib/report";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const schema = z.object({ questionId: z.string().min(1).max(60), answer: z.string() }).strict();
const SAVED = "Your answer is saved, but there is no feedback yet.";

/** Saves the answer first, so it is kept whatever happens to the feedback. */
export const POST = (req: NextRequest, context: { params: Promise<{ id: string }> }) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 20_000, schema });
  if (!body.ok) return body.response;
  const { questionId } = body.data;
  const answer = body.data.answer.trim();
  if (!answer || answer.length > MAX_ANSWER_CHARS) return badRequest(answer ? `Keep your answer under ${MAX_ANSWER_CHARS.toLocaleString("en-AU")} characters.` : "Type your answer first.");
  const job = await findJob(auth.userId, (await context.params).id);
  if (!job) return notFound("Job");
  const mine = { userId: auth.userId, leadId: job._id };
  const at = new Date();
  const prep = await InterviewPrepModel.findOneAndUpdate({ ...mine, "questions.id": questionId }, { $set: { "questions.$.practice": { answer, at, feedback: null } } }, { returnDocument: "after" }).lean();
  if (!prep) return notFound("Question");
  if (await modelRateLimit(auth.userId, "interview-practice", 8)) return NextResponse.json({ error: `${SAVED} You have asked many times in a minute. Wait a moment and try again.`, code: errorCodeFor(429), saved: true }, { status: 429 });
  const { question } = prep.questions.find((item: { id: string }) => item.id === questionId) as { question: string };
  try {
    const user = await UserModel.findById(auth.userId).select("profile").lean();
    const feedback = await reviewAnswer({ question, answer, title: job.title, company: job.company, advert: job.canonicalJobDescription || job.snippet || "" }, (user?.profile || {}) as Partial<Profile>, req.signal);
    // A later try may have replaced this answer while the model was reading it. Its feedback must not end up beside other words.
    await InterviewPrepModel.updateOne({ ...mine, questions: { $elemMatch: { id: questionId, "practice.at": at } } }, { $set: { "questions.$.practice.feedback": feedback } });
    return NextResponse.json({ practice: { answer, at, feedback } });
  } catch (error) {
    reportFailure("interview-practice", error);
    return NextResponse.json({ error: `${SAVED} The AI could not read it just now. Try again in a few minutes.`, code: errorCodeFor(503), saved: true }, { status: 503 });
  }
});

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
