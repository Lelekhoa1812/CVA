/** "Jan 2022 - Present": a start with no end is a job or course that is still going. */
export function periodText(from?: string | null, to?: string | null): string {
  const start = (from || "").trim();
  const end = (to || "").trim();
  if (start) return `${start} - ${end || "Present"}`;
  return end;
}
