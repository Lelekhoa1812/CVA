// Motivation vs Logic:
// Motivation: the daily cap counted applications before a claim was made, so two sessions of one person could both read "59 used" and both send.
// The day also began at the server's midnight, not the applicant's.
// Logic: each person has one counter per Sydney day (the same zone that dates follow-ups). A place is taken with one conditional write that only
// succeeds while the count is under the cap, so concurrent claims cannot all take the last place. A place is given back only when the application
// was not sent.
import { ApplicationSubmissionModel } from "@/lib/models/ApplicationSubmission";
import { AutoApplyDailyQuotaModel } from "@/lib/models/AutoApplyDailyQuota";

const ZONE = "Australia/Sydney";

/** The Sydney wall-clock reading of an instant, written as if it were UTC, so differences give the zone's offset. */
function sydneyWall(instant: number) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(instant));
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second"));
}

/** The moment midnight began in Sydney on the day `now` falls in. It does not depend on the server's time zone. */
export function sydneyDayStart(now = new Date()): Date {
  const wall = new Date(sydneyWall(now.getTime()));
  const midnight = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate());
  const offsetAt = (instant: number) => sydneyWall(instant) - Math.floor(instant / 1000) * 1000;
  // The offset can differ at the start of the day from the offset at the instant, so it is read twice.
  const first = midnight - offsetAt(midnight);
  return new Date(midnight - offsetAt(first));
}

/** The Sydney calendar day `now` falls in, as YYYY-MM-DD. */
export function sydneyDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(now);
}

/** Submissions this person already made today, counting those that may have been sent. Used to start the counter the first time. */
async function alreadyUsed(userId: string, now: Date) {
  return ApplicationSubmissionModel.countDocuments({ userId, by: "agent", createdAt: { $gte: sydneyDayStart(now) } });
}

/**
 * Takes one place of today's cap. Returns the day it was taken on, or null when the cap is reached. The write only succeeds while the count is
 * under the cap, so no two callers can take the same last place.
 */
export async function reserveDailyPlace(userId: string, cap: number, now = new Date()): Promise<string | null> {
  await AutoApplyDailyQuotaModel.init();
  const day = sydneyDayKey(now);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const taken = await AutoApplyDailyQuotaModel.updateOne({ userId, day, used: { $lt: cap } }, { $inc: { used: 1 } });
    if (taken.modifiedCount) return day;
    // The day's counter is there and full, so the cap is reached. Otherwise it is started, from what was already used.
    if (await AutoApplyDailyQuotaModel.exists({ userId, day })) return null;
    try {
      await AutoApplyDailyQuotaModel.create({ userId, day, used: await alreadyUsed(userId, now) });
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  return null;
}

/** Gives back a place taken on `day`, for an application that was not sent. */
export async function releaseDailyPlace(userId: string, day: string) {
  await AutoApplyDailyQuotaModel.updateOne({ userId, day, used: { $gt: 0 } }, { $inc: { used: -1 } });
}
