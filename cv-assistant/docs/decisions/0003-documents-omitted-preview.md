# 0003. Show omitted lines on a Documents version

- Status: accepted
- Date: 2026-12-28
- Deciders: product owner

## Context

Documents already records `content.omitted` when a line is left out for space, relevance or a request. The version list sent to the browser did not include those lines, so a person could download a shorter page without seeing what left. The owner approved a fit preview of omitted lines.

## Decision

Each published version summary includes the omitted lines as plain `{ what, reason }` entries. The workspace lists them beside the page. Cut internals (`factId`, block) stay on the server. A rewrite that merges two source lines into one bullet is not treated as a missing line. A source line the printed bullets do not tell is listed, including on a version stored before that check. A skill, a study, a language or the summary that is no longer on the page is listed the same way.

## Options considered

### Chat reply only
Rejected: the reply can be missed, and later versions need the same list.

### Full content document on the version list
Rejected: the list would carry unused page content.

## Consequences

### Good
- A person can see what left the page before sending it.

### Bad
- Version payloads grow by the omitted list. The list is short.

## Links

- [0001](0001-28-december-owner-scope.md)
- `src/lib/documents/types.ts`
