import { after, NextResponse } from "next/server";
import { modelRateLimit } from "@/lib/rate-limit";
import { advanceRun } from "./run";
import { DocumentError } from "./service";

/** Turns the refusals this module raises on purpose into JSON. Anything else is handled by withSession. */
export async function answer(task: () => Promise<Response>): Promise<Response> {
  try {
    return await task();
  } catch (error) {
    if (error instanceof DocumentError) return NextResponse.json({ error: error.message }, { status: error.status });
    throw error;
  }
}

/** Messages that start model work. */
export const limitTurns = (userId: string) => modelRateLimit(userId, "documents", 10);

/** Works on the run after the response has gone. Only one caller at a time can hold it, so extra calls do nothing. */
export function continueRun(runId: string) {
  after(() => advanceRun(runId));
}
