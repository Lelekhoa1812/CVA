# 0007: Resume Lab keeps every skill and names what it cuts

Date: 2026-12-29
Status: accepted (owner)

## Context
Resume Lab dropped skills past 38, and dropped items, bullet lines and pages to fit two A4 pages without saying which.

## Decision
- No skill count limit. A model's shorter or reordered list is completed from the person's own skills.
- The per-layout bullet limits and the two-page limit stay. The response names what they cut, and the page shows it under the preview.
- Long links break after a separator where that leaves the line at least half used.

## Not chosen
Filling a short last page with unselected work when coaching is off, and a single API error format.

## Consequences
A very long skill list takes room from jobs and projects. The notice names anything that no longer fits.
