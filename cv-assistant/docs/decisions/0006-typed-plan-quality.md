# 0006. Bounded quality floors on the typed page plan

- Status: accepted
- Date: 2026-12-28
- Deciders: product owner, via the 28 December choice to keep the typed page plan and add bounded primitives

## Context

Documents already designs with a typed page plan. Fit can shrink the top and bottom margins, and a request for an ATS or Harvard page had no plan field that code could enforce. The owner kept the typed plan and asked for bounded primitives rather than free HTML.

## Decision

A plan may carry `quality`: `ats-plain` or `harvard-formal`. ATS forces one column, drops shapes and holds every margin at 12.7 mm. Harvard holds equal margins of at least 19.05 mm and drops shapes. Fit cannot cross the margin floor. Languages may be a line, a list or tags. Body type stays at the existing 9.5 pt floor.

## Options considered

### Free HTML
Rejected earlier. Free HTML lost text or overflowed.

### Raising every page to 10 pt
Rejected for this slice. The approved body floor remains 9.5 pt unless a request names a larger minimum.

## Consequences

### Good
- An ATS or Harvard request is enforced by code on the same plan language.
- Tightening a page cannot slip under the margin floor that request named.

### Bad
- A Harvard page uses more margin, so more lines may be left out. Those lines stay on the omitted list.
- A later request for two columns drops the ATS or Harvard floor, so the page can sit side by side again.

## Links

- [0001](0001-28-december-owner-scope.md)
- `src/lib/documents/layout.ts`
