# 0007: Resume Lab keeps every skill and names what it cuts

Date: 2026-12-29
Status: accepted (owner)

## Context
Resume Lab dropped skills past 38, and dropped items, bullet lines and pages to fit two A4 pages without saying which.

## Decision
- No skill count limit. A model's shorter or reordered list is completed from the person's own skills.
- Every bullet line prints when any setting fits the whole text on two pages. The per-layout bullet limits apply only when none does, before any job or project is dropped. The two-page limit stays. The response names what was cut, and the page shows it under the preview.
- A boxed item that would leave a quarter of a page empty continues in a second box.
- Long links break after a separator where that leaves the line at least half used.

## Not chosen
Filling a short last page with unselected work when coaching is off, and a single API error format.

## Consequences
A very long skill list takes room from jobs and projects. The notice names anything that no longer fits.

## Larger type on a short last page (29 December 2026)
Tried up to +1 pt body text on the stretched last page, then dropped. Page fill rose only 0.01 to 0.02 over spacing alone. Boxed and italic lines did not grow with the body text, and page 2 of a two-page resume was set visibly larger than page 1. The stretch stays spacing only.
