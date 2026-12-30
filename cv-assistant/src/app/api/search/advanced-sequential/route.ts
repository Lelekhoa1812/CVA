import { modelRateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/http/json";
import { searchFiltersSchema, advancedSearchQuestionSchema, advancedSearchAnswerSchema } from "@/lib/search/schema";
import { SEARCH_SOURCES } from "@/lib/search/types";
import { withSession } from "@/lib/http/route";
import { loadUserContextSnapshot } from "@/lib/career/context";
import { buildSequentialQuestion } from "@/lib/search/server/intent";
import { buildSearchInstructionContext } from "@/lib/search/server/utils";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

const sequentialSchema = z.object({
  jobTitle: z.string().trim().min(1).max(200),
  location: z.string().trim().min(1).max(200),
  filters: searchFiltersSchema.default({ postedWithin: "any", workplaceMode: "any", employmentType: "any" }),
  selectedSources: z.array(z.enum(SEARCH_SOURCES)).max(SEARCH_SOURCES.length).default([]),
  searchInstruction: z.string().trim().max(1200).default(""),
  previousQuestions: z.array(advancedSearchQuestionSchema).max(10).default([]),
  previousAnswers: z.array(advancedSearchAnswerSchema).max(10).default([]),
});

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return withSession(req, async (auth) => {
  const limited = await modelRateLimit(auth.userId, "intake", 30);
  if (limited) return limited;

  const raw = await readJsonBody(req, { maxBytes: 100_000 });
  if (!raw.ok) return raw.response;
  const parsed = sequentialSchema.safeParse(raw.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Job title and location are required.", code: errorCodeFor(400) }, { status: 400 });
  }

  const { jobTitle, location, filters, selectedSources, searchInstruction, previousQuestions, previousAnswers } = parsed.data;
  // The five-question cap lives on the server too: a client-supplied history longer than that is refused instead of trusted.
  if (previousQuestions.length > 5 || previousAnswers.length > 5) {
    return NextResponse.json({ error: "Too many previous questions.", code: errorCodeFor(400) }, { status: 400 });
  }

  const snapshot = await loadUserContextSnapshot(auth.userId);
  const context = buildSearchInstructionContext({
    request: {
      jobTitle,
      location,
      filters,
      selectedSources,
      searchInstruction,
      maxResultsPerSource: 50,
    },
    context: {
      targetRoles: snapshot.targetRoles,
      preferredLocations: snapshot.workPreferences.preferredLocations,
      preferredSources: snapshot.searchPreferences.sources,
      remoteOnly: snapshot.workPreferences.remoteOnly || snapshot.searchPreferences.remoteOnly,
      techStackPreferences: snapshot.techStackPreferences,
      cultureSignals: snapshot.cultureSignals.map((signal) => signal.label),
    },
  });

  const result = await buildSequentialQuestion({
    request: {
      jobTitle,
      location,
      filters,
      selectedSources,
      searchInstruction,
    },
    context,
    previousQuestions,
    previousAnswers,
    experiences: snapshot.candidateFacts.filter((fact) => fact.kind === "experience"),
  });

  return NextResponse.json(result);
  });
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
