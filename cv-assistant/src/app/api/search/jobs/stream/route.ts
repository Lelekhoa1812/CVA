import { boundedJson } from "@/lib/http/json";
import { getSession } from "@/lib/auth-session";
import { modelRateLimit } from "@/lib/rate-limit";
import { connectToDatabase } from "@/lib/db";
import {
  completePersistedSearchCampaign,
  createPersistedSearchCampaign,
  recordSearchLead,
} from "@/lib/career/search-persistence";
import { searchRequestSchema } from "@/lib/search/schema";
import { streamSearchJobs } from "@/lib/search/server/stream";
import { expandSearchInstruction } from "@/lib/search/server/intent";
import { buildSearchInstructionContext, mergeSearchInstructionExpansion } from "@/lib/search/server/utils";
import { loadUserContextSnapshot } from "@/lib/career/context";
import type { ErrorEvent, SearchSource } from "@/lib/search/types";
import type { NextRequest } from "next/server";
import { reportFailure } from "@/lib/report";
import { errorCodeFor } from "@/lib/http/error";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorLine(message: string, fatal = false): Uint8Array {
  const event: ErrorEvent = { type: "error", message, fatal };
  return new TextEncoder().encode(`${JSON.stringify(event)}\n`);
}

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const auth = await getSession(req);
  if (!auth) {
    return new Response(JSON.stringify({ error: "Unauthorized", code: errorCodeFor(401) }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const limited = await modelRateLimit(auth.userId, "search", 8);
  if (limited) return limited;

  const parsedBody = searchRequestSchema.safeParse(await boundedJson(req));
  if (!parsedBody.success) {
    return new Response(
      JSON.stringify({
        error: parsedBody.error.issues[0]?.message || "Invalid search payload.",
        code: errorCodeFor(400),
      }),
      {
        status: 400,
        headers: { "Content-Type": "application/json" },
      },
    );
  }

  await connectToDatabase();
  const snapshot = await loadUserContextSnapshot(auth.userId);
  const instructionExpansion = await expandSearchInstruction({
    request: parsedBody.data,
    context: buildSearchInstructionContext({
      request: parsedBody.data,
      context: {
        targetRoles: snapshot.targetRoles,
        preferredLocations: snapshot.workPreferences.preferredLocations,
        preferredSources: snapshot.searchPreferences.sources,
        remoteOnly: snapshot.workPreferences.remoteOnly || snapshot.searchPreferences.remoteOnly,
        techStackPreferences: snapshot.techStackPreferences,
        cultureSignals: snapshot.cultureSignals.map((signal) => signal.label),
      },
    }),
  });
  const enrichedRequest = mergeSearchInstructionExpansion(parsedBody.data, instructionExpansion);
  const campaign = await createPersistedSearchCampaign(auth.userId, enrichedRequest);

  return new Response(
    new ReadableStream<Uint8Array>({
      async start(controller) {
        let isClosed = false;
        let persistedResultCount = 0;
        const blockedSources = new Set<SearchSource>();
        let finalized = false;

        // Motivation vs Logic:
        // Motivation: Vercel can run this feature only if the crawl stays inside the Node.js runtime rather than
        // spawning a separate Python process that the platform does not provide as part of a Next.js function.
        // Logic: Keep the route focused on auth, validation, and streaming orchestration, then forward the native
        // TypeScript crawler's async-generator events directly so the frontend preserves the same live contract.

        const safeClose = () => {
          if (isClosed) return;
          isClosed = true;
          try {
            controller.close();
          } catch {
            // The stream may already be closed if the client disconnects mid-chunk.
          }
        };

        const safeEnqueue = (value: Uint8Array) => {
          if (isClosed) return;
          try {
            controller.enqueue(value);
          } catch {
            isClosed = true;
          }
        };

        const finalizeCampaign = async (args?: {
          status?: "completed" | "failed" | "canceled";
          errorMessage?: string;
          totalResults?: number;
        }) => {
          if (finalized) return;
          finalized = true;

          await completePersistedSearchCampaign(campaign._id.toString(), {
            totalResults: args?.totalResults ?? persistedResultCount,
            blockedSources: [...blockedSources],
            errorMessage: args?.errorMessage,
            status: args?.status || "completed",
          });
        };

        try {
          for await (const event of streamSearchJobs(enrichedRequest, { signal: req.signal })) {
            if (req.signal.aborted) {
              await finalizeCampaign({ status: "canceled" });
              safeClose();
              return;
            }

            if (event.type === "source-progress" && event.status === "blocked") {
              blockedSources.add(event.source);
            }

            if (event.type === "result") {
              const { isNew, lead } = await recordSearchLead(auth.userId, campaign._id.toString(), event.result);
              event.result.seenBefore = !isNew;
              event.result.leadId = String(lead._id);
              event.result.tracked = Boolean(lead.track?.stage);
              persistedResultCount += 1;
            }

            if (event.type === "complete") {
              event.blockedSources.forEach((source) => blockedSources.add(source));
              persistedResultCount = event.totalResults;
              await finalizeCampaign({
                status: "completed",
                totalResults: event.totalResults,
              });
            }

            safeEnqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`));
          }
        } catch (error) {
          if (!req.signal.aborted) {
            reportFailure("search", error);
            const message = "The search stopped unexpectedly. Please try again.";
            await finalizeCampaign({ status: "failed", errorMessage: message });
            safeEnqueue(errorLine(message, true));
          } else {
            await finalizeCampaign({ status: "canceled" });
          }
        } finally {
          if (!finalized) {
            await finalizeCampaign({
              status: req.signal.aborted ? "canceled" : "completed",
            });
          }
          safeClose();
        }
      },
      cancel() {
        req.signal.throwIfAborted?.();
      },
    }),
    {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
      },
    },
  );
}

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
