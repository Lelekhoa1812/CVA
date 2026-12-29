import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { loadUserContextSnapshot, updateUserContextSnapshot } from "@/lib/career/context";
import { readJsonBody } from "@/lib/http/json";
import { badRequest, withSession } from "@/lib/http/route";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const list = z.array(z.string().trim().min(1).max(120)).max(30);
const money = z.number().int().min(0).max(5_000_000);
const schema = z.object({ jobTitles: list, preferredLocations: list, avoidLocations: list, remoteOnly: z.boolean(), salaryFloor: money, targetMin: money, targetMax: money });
type Snapshot = Awaited<ReturnType<typeof loadUserContextSnapshot>>;
const view = (context: Snapshot) => ({
  preferences: { jobTitles: context.searchPreferences.jobTitles, preferredLocations: context.workPreferences.preferredLocations, avoidLocations: context.workPreferences.avoidLocations, remoteOnly: context.workPreferences.remoteOnly, salaryFloor: context.compensation.salaryFloor, targetMin: context.compensation.targetMin, targetMax: context.compensation.targetMax, currency: context.compensation.currency || "AUD" },
});

export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json(view(await loadUserContextSnapshot(auth.userId))));

export const PUT = (req: NextRequest) => withSession(req, async (auth) => {
  const body = await readJsonBody(req, { maxBytes: 40_000, schema });
  if (!body.ok) return badRequest("Check the preferences and try again.");
  const next = body.data;
  if (next.targetMax && next.targetMin > next.targetMax) return badRequest("The lower end of your range is above the upper end.");
  if (next.targetMax && next.salaryFloor > next.targetMax) return badRequest("The lowest salary you would accept is above the top of your range.");
  const current = await loadUserContextSnapshot(auth.userId);
  return NextResponse.json(view(await updateUserContextSnapshot(auth.userId, {
    targetRoles: next.jobTitles,
    searchPreferences: { ...current.searchPreferences, jobTitles: next.jobTitles, locations: next.preferredLocations, remoteOnly: next.remoteOnly },
    compensation: { currency: current.compensation.currency || "AUD", salaryFloor: next.salaryFloor, targetMin: next.targetMin, targetMax: next.targetMax },
    workPreferences: { ...current.workPreferences, modes: next.remoteOnly ? ["remote"] : current.workPreferences.modes, preferredLocations: next.preferredLocations, avoidLocations: next.avoidLocations, remoteOnly: next.remoteOnly },
  })));
});

export const POST = notAllowed("GET, PUT");
export const PATCH = notAllowed("GET, PUT");
export const DELETE = notAllowed("GET, PUT");
