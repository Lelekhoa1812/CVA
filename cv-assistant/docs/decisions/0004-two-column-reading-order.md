# 0004. Gate two-column reading order page by page

- Status: accepted
- Date: 2026-12-28
- Deciders: product owner

## Context

The finished-PDF check required one-column text to come back in content order. Two-column pages that ran over a page were left unchecked, because a sidebar on page 1 is read before the main column continues on page 2. That page-at-a-time reading is expected. A real scramble on one page was not gated.

## Decision

One-column reading order stays a whole-document check. Two-column reading order follows the lines that appear once, page by page. A page that fails is not published.

## Options considered

### Keep the multi-page exemption
Rejected: a two-column page could publish with its unique lines out of order.

### Require whole-document order on two-column pages
Rejected: a valid sidebar on page 1 would fail whenever the main column continues later.

## Consequences

### Good
- A scrambled two-column page is blocked.
- A normal two-column resume that continues onto the next page still publishes.

### Limits
- Repeated titles and places are not used for the page check, because they appear on more than one page.
