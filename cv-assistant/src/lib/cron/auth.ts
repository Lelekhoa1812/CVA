import { createHash, timingSafeEqual } from "node:crypto";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Only the scheduler knows CRON_SECRET. With none set, everybody is refused. Hashing first makes the lengths equal, so the comparison takes the same time for any guess. */
export function isCronRequest(headers: Headers): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  return timingSafeEqual(digest(headers.get("authorization") || ""), digest(`Bearer ${secret || ""}`)) && Boolean(secret);
}
