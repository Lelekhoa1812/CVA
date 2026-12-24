# CV Assistant continuous audit and refinement

Keep auditing CV Assistant and ship verified improvements, starting with custom resume and cover-letter PDFs. The Codex Goal stays active across cycles. For the last shipped state, read [handoff.md](handoff.md).

## Confirmed scope

- Compare the current typed page plan and Chromium renderer with an extended typed spec and constrained HTML/CSS. Use the same frozen synthetic cases and checks for each. The first milestone must demonstrate flexible layouts for both document types, with content retention, reading order, visual quality and interruption recovery.
- For PDF pagination, try modest tightening first. Use a clean section break when two pages read better. The first UX prototype is fit choices with a preview of any content cuts.
- The owner authorized active-benign QA on the local CVA app using synthetic data and a disposable loopback database. Use `5eec520` as the API audit baseline, the current API contract as the compatibility standard and RFC 9457 for error proposals. Keep live model calls off. Report after every cycle.
- Ask before choosing new features, adopting a renderer or making a user-facing design change. Give the owner the evidence, options, tradeoffs and recommendation through the structured question tool. Keep independent approved work moving while waiting.
- Use only `gpt-6-luna` subagents. At the current concurrency limit, run up to three independent scouts or testers plus the lead. Rotate slots for fresh-context replication and adversarial review. Testers observe and report evidence. The lead owns edits and publication.
- Commit and push verified changes to `origin/main`. Use `cv-assistant/docs/deployment.md` as the release handoff. Confirm any production promotion or live smoke scope separately.

## Workstreams

| Workstream | Evidence and next action |
| --- | --- |
| PDF generation and agent | Trace brief, facts, plan, rendering, reader, versions and sweep. Use agentic-researcher to preregister the comparator and reverse-engineer-anything when a claim needs authorized runtime or shipped-artifact evidence. Compare leading products through their public docs and permitted observable behavior. Use source for this repo. |
| Platform, API and architecture | Map profile and import, job search and alerts, tracking, application preparation, interview, account and document flows. Run api-audit, architecture-audit and agentic-verifier. For each finding, record the invariant, evidence and strength, impact, next action and owner decision if needed. Assess model and render timeouts, persistence, retries, idempotency, ownership and failure recovery. |
| UI and usability | Use frontend-skill and design-taste-frontend with the existing [product](cv-assistant/PRODUCT.md) and [design](cv-assistant/DESIGN.md) rules. Measure the main journeys at 1440, 390 and 320 px, including keyboard operation, focus, error recovery and small-screen overflow. Capture desktop and mobile evidence before and after a change. |

## Proposed backlog for owner review

| Priority | Candidate | Evidence to decide |
| --- | --- | --- |
| First milestone | Reusable themes and more layout primitives across resumes and letters | The [document pipeline](cv-assistant/docs/features/documents.md) already separates wording and layout. Compare achievable layouts, narrow-edit stability and rendering failure rates before widening the schema. |
| First milestone | Visible fit choices and a preview of omitted lines | The [handoff](handoff.md) records dense one-page resumes dropping lines. Use the existing structured omitted items for a fit preview. Check whether readers can see what will be cut, choose a second page and retain their current version until they decide. |
| Next | Wider script support | The handoff and PDF tests identify glyph limits. Confirm shaping, extraction and fallback behavior before proposing supported scripts. |
| Next | Search recovery and more predictable list navigation | [API docs](cv-assistant/docs/api-reference.md) describe source failures delivered as stream events and fixed job list limits. Check whether people can see failures, retry a source and reach older items. |
| Good to have | Document presets for pairing a resume with a letter, export history, and alert-capacity feedback | Validate what the existing matching design, version history and alerts already provide. Propose a change only where testing identifies a missing user action. |

## PDF milestone checks

- Freeze versioned synthetic profiles, expected content, design briefs and scoring before comparing. Include an ordinary letter and resume, a dense resume, multipage columns, multilingual text, a narrow edit and a render retry. Repeat with the same renderer, fonts and environment. Record output hashes, timings and oracle results.
- Assert that each requested must-keep field appears once in the canonical content and extracted PDF. Assert a declared reading order and check the one-column and Word copies for semantic fidelity. Record any intentional cut as a user-visible outcome.
- Gate page size and count, overflow, clipped and hidden text, overlap, minimum print size and contrast against the rendered background. Check every page raster. Use an independent visual reader for brief fulfillment and marginal cases. A successful print or a single vision score is insufficient evidence of quality.
- Interrupt a synthetic run after a persisted checkpoint and verify the same request resumes, with one published version and the prior version recoverable. Test cancellation, stale leases, timeout and budget exhaustion with deterministic doubles.

## Cycle and release gates

1. Start with the current checkpoint, exact Git ref and current approvals. Initialize an ignored journal per slice with the continuous-refine-loop helper. Use its five-iteration default and pivot or escalate a stalled slice.
2. Run Investigate, Design, Implement, Execute, Test, Evaluate, Audit, Repair, Refine and Revalidate in order. Record exact commands, outcomes and outstanding findings. Use the QA tester flow to scope synthetic tests, triage evidence and have a fresh reviewer reproduce any defect before reporting it as verified.
3. Re-run the relevant checks from a clean state. Before pushing app changes, run the offline CI-equivalent suites, TypeScript, lint and build. Verify CI on the pushed commit and update the handoff with results, remaining risks, approvals and where to resume. Never load the live database configuration into local QA.
4. Report each cycle with verified changes, measured results, skipped checks and the next approved slice. A passing cycle closes its own journal. The mission continues until the owner closes it.

## Resume point

- Starting source and remote main matched at `67be665`. The handoff identifies `5eec520` as the deployed app baseline.
- The first source scan found five document paths missing from the route summary. The inventory now matches all 71 source paths and 97 explicitly exported method/path pairs, including the catch-all. The source matches `5eec520`. There is no tracked OpenAPI spec. All 19 local HTTP smoke checks passed, covering the added paths and catch-all with signed-out and synthetic signed-in requests. The full API runtime audit is open.
- The architecture scanner flagged two document import groups. TypeScript emission showed acyclic runtime edges within those groups. This check covered the flagged files only. The scanner does not resolve `@/` aliases.
- The provider reader has request and idle deadlines, bounds pending SSE events and enforces the 400,000-character answer limit even at EOF. Offline regressions cover byte-slice boundaries, the exact answer limit and over-limit responses. Downstream validation of every model response is still open.
- The three writing and clarifications routes now enforce their documented 100,000-byte limit while reading JSON. Local HTTP checks covered signed-out requests, malformed and exact-boundary bodies, and over-limit bodies both with and without a length header. The shared JSON reader tests also confirm that reading stops at the cap and preserves split UTF-8 input.
- The offline document suite passed all 174 tests, including Chromium renders, worker termination at seven points and crash recovery after publication. Run `npm run test:documents` with a disposable loopback MongoDB in a scrubbed environment. Use `tests/documents/render-all.ts` to reproduce the gallery. The Boardroom and Folio resumes both passed the current checks with largely empty second pages in three of three renders. Assess page breaks separately from clipping and content checks.
- Signed-in Chromium smoke reached Documents, My jobs and Profile at 1440, 390 and 320 px with no horizontal page overflow and the skip link first in tab order. Empty documents and jobs states and the fresh profile form were checked after loading. Populated states and complete journeys still need review.
- Public docs establish editor controls and renderer capabilities to compare. Reactive Resume documents layout arrangement and typography controls. Rezi describes a guided ATS formatting workflow. Typst exposes page layout primitives and explicitly warns that assistive technology cannot read page decoration regions. Playwright prints with print CSS. These are documented capabilities and vendor claims. Verify exported output against the same local oracles before drawing quality conclusions. [Reactive Resume](https://docs.rxresu.me/) · [Rezi](https://www.rezi.ai/) · [Typst page reference](https://typst.app/docs/reference/layout/page/) · [Playwright page.pdf](https://playwright.dev/docs/api/class-page#page-pdf)
- Include explicit section boundaries in the comparison. Reactive Resume documents keeping a section on one page and starting a section on a new page. Typst documents a manual break that can skip an already empty page. Test an explicit break, an overlong section and a break at the start of a page under each candidate. Use printed page coordinates for instructions inside parallel columns. [Reactive Resume layout guide](https://docs.rxresu.me/guides/arranging-the-layout) · [Typst page break reference](https://typst.app/docs/reference/layout/pagebreak/) · [CSS Fragmentation](https://www.w3.org/TR/css-break-3/)
- First comparator cycle: `.goal-loop/research` contains the planned case matrix and a preregistered pagination pilot. The pilot aborted in its anchor control when Boardroom rendered a name in all caps. No comparative score was recorded. Await the owner's evaluator correction decision while continuing independent work. QA captures and local journals are ignored. Keep the approved rubric, reproducible checks and concise findings in tracked files so a fresh clone can resume.
- Fit preview prototype: local commit `2182ecb` on `codex/pdf-fit-preview` renders synthetic resumes and presents measured page counts, body sizes and omitted lines. In the ordinary case, two pages at 11.6 pt became one at 10.64 pt with identical extracted text. The long resume kept all wording on three pages at 10.4 pt. The one-page option used 9.5 pt and dropped 19 lines, verified against both PDF texts. Locking the long resume's wording made the one-page option unavailable.
- The fit prototype passed a fresh production build and eight Chromium checks covering 1440, 1024, 768, 390 and 320 px, mobile dark mode, keyboard selection and focus return. Reproduce with `tests/documents/fit-preview-prototype.ts` and `tests/documents/fit-preview-browser.mjs` in the prototype worktree. The prototype records a choice locally. Confirm which production entry points should require explicit review before persisting a fit.
