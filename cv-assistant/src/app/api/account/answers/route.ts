import { isValidObjectId } from "mongoose";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, notFound, withSession } from "@/lib/http/route";
import { AutoApplyMemoryModel } from "@/lib/models/AutoApplyMemory";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The answers Auto Apply remembers and reuses on later forms. */
export const GET = (req: NextRequest) => withSession(req, async (auth) =>
  NextResponse.json({ answers: await AutoApplyMemoryModel.find({ userId: auth.userId, scope: "reusable_profile" }).select("questionPattern answer updatedAt").sort({ updatedAt: -1 }).limit(500).lean() }));

export const PATCH = (req: NextRequest) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 20_000, schema: z.object({ id: z.string(), answer: z.string().trim().max(20_000) }) });
  if (!body.ok) return body.response;
  if (!isValidObjectId(body.data.id)) return notFound("Answer");
  if (!body.data.answer) return badRequest("Write an answer first.");
  if (body.data.answer.length > 5_000) return badRequest("Keep the answer under 5,000 characters.");
  const saved = await AutoApplyMemoryModel.updateOne({ _id: body.data.id, userId: auth.userId }, { $set: { answer: body.data.answer, source: "user", confidence: 1 } });
  return saved.matchedCount ? NextResponse.json({ ok: true }) : notFound("Answer");
});

export const DELETE = (req: NextRequest) => withSession(req, async (auth) => {
  const id = req.nextUrl.searchParams.get("id") || "";
  if (!isValidObjectId(id)) return badRequest("Choose an answer to forget.");
  const gone = await AutoApplyMemoryModel.deleteOne({ _id: id, userId: auth.userId });
  return gone.deletedCount ? NextResponse.json({ ok: true }) : notFound("Answer");
});

export const POST = notAllowed("GET, PATCH, DELETE");
export const PUT = notAllowed("GET, PATCH, DELETE");
