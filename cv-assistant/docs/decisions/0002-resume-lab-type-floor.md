# 0002. Resume Lab body type floor of 9.5 pt

- Status: accepted
- Date: 2026-12-28
- Deciders: product owner

## Context

Documents refuses body text below 9.5 pt (`MIN_BODY_PT` in `src/lib/documents/checks.ts`). Resume Lab density presets printed body at 7.15, 6.9 and 6.55 pt, and contact lines even smaller. Public resume guidance and Reactive Resume warn below 9–10 pt. The owner approved raising Lab type toward 9.5 pt.

## Decision

Resume Lab body text stays at 9.5 pt or larger. Contact text stays at 7.5 pt or larger, matching Documents `MIN_CONTACT_PT`. Fit uses tighter spacing and drops the weakest item. It does not shrink type to make room. "Small" keeps 9.5 pt and skips the enlarge step. Automatic size may grow to 10 pt when that adds no page.

## Options considered

### Keep shrinking to 6.55 pt
Rejected: unreadable next to Documents and below common readability floors.

### Floor at 9 pt
Rejected: Documents already uses 9.5 pt, and the owner asked to move toward that floor.

### Allow a third page
Rejected: Lab still promises at most two pages.

## Consequences

### Good
- Lab and Documents share a readable body floor.
- Dropped items are already reported on the Resume Lab page.

### Bad
- Long profiles that used to fit by shrinking will omit items.
- Render tests that required every word on the eight-job fixture must allow a reported omission.

## Links

- [0001](0001-28-december-owner-scope.md)
- `src/lib/resume/pdf-renderer.ts`
