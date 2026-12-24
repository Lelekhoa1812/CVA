# CV Assistant continuous audit and refinement

Keep auditing CV Assistant and ship verified improvements, starting with custom resume and cover-letter PDFs. The Codex Goal stays active across cycles. For the last shipped state, read [handoff.md](handoff.md).

## Confirmed scope

- Compare the current typed page plan and Chromium renderer with an extended typed spec and constrained HTML/CSS. Use the same frozen synthetic cases and checks for each. The first milestone must demonstrate flexible layouts for both document types, with content retention, reading order, visual quality and interruption recovery.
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
| First milestone | Visible fit choices and a preview of omitted lines | The [handoff](handoff.md) records dense one-page resumes dropping lines. Check whether requested facts survive, and whether the UI makes choices about cuts and extra pages clear. |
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
- The first source scan found five document paths missing from the route summary. The inventory now matches all 71 source paths and 97 explicitly exported method/path pairs, including the catch-all. The source matches `5eec520`. There is no tracked OpenAPI spec. Runtime contracts still need verification.
- The architecture scan flagged two document import groups. It does not resolve `@/` aliases and its eager graph can include type-only edges. Validate the runtime graph before treating a group as an execution cycle.
- The agent scan flagged six warnings in `src/lib/ai.ts`. The streaming reader has request and idle deadlines. Inspect the remaining frame buffer bound and the downstream validation of each model response before grading warnings.
- The current offline Chromium baseline passed 17 render checks using `cd cv-assistant` and `node -r tsconfig-paths/register -r sucrase/register/ts tests/documents/render-tests.ts` in a scrubbed environment. This includes long names, fonts, text round trips, one-page fitting, custom layout elements and fallback. It does not score the new comparison cases.
- Public docs establish editor controls and renderer capabilities to compare. Reactive Resume documents layout arrangement and typography controls. Rezi describes a guided ATS formatting workflow. Typst exposes page layout primitives and explicitly warns that assistive technology cannot read page decoration regions. Playwright prints with print CSS. These are documented capabilities and vendor claims. Verify exported output against the same local oracles before drawing quality conclusions. [Reactive Resume](https://docs.rxresu.me/) · [Rezi](https://www.rezi.ai/) · [Typst page reference](https://typst.app/docs/reference/layout/page/) · [Playwright page.pdf](https://playwright.dev/docs/api/class-page#page-pdf)
- First comparator cycle: register the shared instrument in `.goal-loop/research` and run synthetic baseline cases before implementing a candidate. QA captures and local journals are ignored. Keep the approved rubric, reproducible checks and concise findings in tracked files so a fresh clone can resume.
