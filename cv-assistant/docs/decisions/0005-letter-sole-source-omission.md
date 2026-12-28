# 0005. Omit an unchecked letter sentence with no clear sole-source match

- Status: accepted
- Date: 2026-12-28
- Deciders: product owner

## Context

When proof failed, an unchecked cover-letter sentence could be replaced by its only cited profile sentence even when the two described different work. The owner chose to omit and explain that case. A held prototype tried to judge event identity and must not ship.

## Decision

Keep the existing overlap check. Do not substitute a sole cited sentence just because it is the only citation. If overlap does not already choose a replacement, leave the sentence out. The reply still says how many sentences were left out.

## Options considered

### Keep sole-source substitution
Rejected: the frozen relevance set substituted every unrelated sole source.

### Apply the held correspondence prototype
Rejected: independent review found it matched the examples rather than event identity, and it omitted related paraphrases.

## Consequences

### Good
- An unrelated sole source is no longer printed in place of an unchecked sentence.

### Limits
- Overlap can still choose some unrelated specificity cases. That matcher gap stays open.
- Related paraphrases with weak overlap are omitted rather than restored.
