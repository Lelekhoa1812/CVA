# 0001. 28 December owner scope for the audit mission

- Status: accepted
- Date: 2026-12-28
- Deciders: product owner

## Context

The continuous audit found silent UI failures, a Documents fit path that drops lines without listing them on the page, Resume Lab body type down to 6.55 pt, job pages that do not list linked documents, and a phone Documents layout that puts chat above the page. The owner was asked which of these to build, how far PDF layout may go, how UI work should stay inside DESIGN.md, and where QA may run.

## Decision

Work every approved item, in this order, at the highest quality measurements: silent-failure recovery; Documents fit preview of omitted lines; Resume Lab type size toward 9.5 pt; job-linked resume and letter documents; a phone jump to the page. Keep the typed page plan and add bounded primitives later. Keep UI work inside DESIGN.md after browser measurement. QA uses the local app, synthetic data and a disposable loopback database. Decision records live in `cv-assistant/docs/decisions`. Parser-text view and per-source search retry were not approved.

## Options considered

### First slice only
Build one item and wait. Rejected: the owner asked to work all approved items in order.

### Free HTML/CSS layout
Rejected earlier: free HTML lost text or overflowed about half the time. The owner kept the typed plan.

### Production QA
Rejected for this round. Live model calls and the live database stay off.

## Consequences

### Good
- Recovery, fit preview, type floor, job package and phone jump can ship without a renderer rewrite.
- QA stays off the live database.

### Bad
- Raising Resume Lab type will drop items that used to fit by shrinking type. Tests that required every word on long fixtures must allow reported omissions.
- Parser view and per-source retry stay out of this round.

## Links

- [GOAL.md](../../../GOAL.md)
- [handoff.md](../../../handoff.md)
