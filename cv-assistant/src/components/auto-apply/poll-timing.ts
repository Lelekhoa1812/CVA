/** How long to wait before the next poll of a running search. It starts at `base`, backs off while nothing changes, and stops at 10 seconds. */
export function nextPollDelay(unchangedPolls: number, base: number): number {
  return Math.min(base * 2 ** Math.floor(Math.max(0, unchangedPolls) / 3), 10_000);
}
