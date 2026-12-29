# Mission log

Tracked DoD and TODO for the continuous audit. Journals with command output stay in ignored `.goal-loop/`.

## Definition of done for a slice

- Acceptance checks for that slice passed on a fresh run.
- Relevant offline suites, TypeScript and lint passed.
- A reader that did not write the change reproduced any reported defect, or the finding stayed a candidate.
- `GOAL.md` and `handoff.md` name the commit, remaining risks and the next approved slice.
- No live database and no live model calls unless the owner authorized them.

## TODO

| ID | Item | Status |
| --- | --- | --- |
| T-001 | Owner confirmation of 28 December backlog and first slice | done |
| T-002 | Silent-failure recovery on Home, Search, Cover letter, Settings, `/jobs/save` | implemented; Mongo suites passed; signed-in empty journeys measured; remaining recovery copy patched after UI review |
| T-003 | Documents fit preview of omitted lines | implemented; extras 10/10 and runs 54/54 passed; signed-in preview listed a dropped Tidewatch line at 390; a merged rewrite is not listed; a dropped skill, study, language or summary is listed on the version |
| T-004 | Resume Lab type-size floor | implemented in source; resume render 12/12 including 9.5 pt body lock |
| T-005 | Parser-text view for designed PDFs | not approved this round |
| T-006 | Two-column reading-order gate | implemented in source; unique lines on each page must stay in order |
| T-007 | Auto Apply GET vs sweep recovery | implemented in source; GET leaves a short silence alone and carries on after the sweep window |
| T-008 | Letter sole-source omission with fresh fixtures | sole-source substitution stopped; overlap-only still selects some unrelated specificity cases; held prototype not shipped |
| T-009 | Browser measurement of main journeys at 1440, 390 and 320 px | login, empty journeys, designed document workspace, job page and profile measured; Home, document and job page measured at 320; Profile, Documents and Find jobs measured in dark at 1440 and 390 |
| T-010 | Refresh stale docs (`api-reference.md` paging, `documents.md` model-call budget, architecture page table) | done |
| T-011 | Job-linked resume and letter documents | job page listed the linked resume at 1440, 390 and 320 |
| T-012 | Phone “See the page” jump on Documents | measured at 390 and 320: 44 px, jumped to `#page-preview`, preview focused, heading sat below the 57 px header; the jump also shows before the first version |
| T-013 | Bounded typed-plan quality floors | ATS and Harvard floors, language list/tags, and margin squeeze floor are in source; content tests cover the plan checks |
| T-014 | Edit words overlay tap targets | overlay hits measured 44 px at 1440 and 390 in light and dark; printed rings stayed on the words; a press opened the nearest line |
| T-015 | Keep bullets on a one-line job or project | compose and seed CSS keep disc markers; QA resume version 3 shows markers on Freightwise and Tidewatch; content tests 89/89; Documents 254/254 |
| T-016 | Ended-session recovery copy on Profile | Save and Enhance say to sign in, then try again; measured at 1440 and 390 in light and dark; API 401 body unchanged; input tests 11/11 |
| T-017 | Ended-session Photo recovery and dialog stacking | Photo says Please sign in again; dialogs portal above the preview; measured at 1440 and 390 in light and dark; input tests 11/11 |
| T-018 | Reader preview close, Harvard equal fit, recovery and DESIGN tokens | Close 44 px; dialog 16 px; Harvard fit 20.15 mm on all four sides; skip and jobs filters 12 px; Documents 254/254 |
| T-019 | Solid shared secondary Button fill | Rename Cancel solid at 1440 and 390 in light and dark; height 44; radius 12; Documents 254/254 |
| T-020 | Solid remaining measured panel and control fills | Card 16 px and solid; unselected platform chips, surface-subtle, stepper and disclosures solid at 1440 and 390 in light and dark; Documents 254/254 |
| T-021 | Download and remaining recovery copy | Failed Documents PDF, Word, Settings export and calendar file stay on the page with Please sign in again and Try again at 44 px; signed-in downloads still 200; input tests 12/12 |
| T-022 | Remaining DESIGN.md panel, type, Search keep-earlier and solid fills | Result-well 16 px; brand Manrope; TracePanel flattened; Search keeps earlier results and offers Change the search; remaining selected, warning and status fills solid at 1440 and 390 in light and dark |
| T-023 | DESIGN.md panel and control corners, solid Apply for me alert | Not-found and error panels 16 px; phone search bar 16 px; action and toggle controls 12 px; Apply for me no-link alert solid at 1440 in light and dark; Documents 254/254 |
| T-024 | Find jobs extra-questions error panel corners | Measured 16 px at 1440 and 390 in light and dark; recovery copy kept; search 17/17; Documents 254/254 |
| T-025 | Skipped Auto Apply match-row contrast | Removed opacity 0.7; light muted text and chips measured 6.58:1 at 1440, 390 and 320; Skipped chip kept; Auto Apply 67/67; Documents 254/254 |
| T-026 | Resume Lab destructive badge contrast and remaining 16 px panels | Destructive badge solid surface-2; light 7.25:1, dark 6.64:1 at 1440 and 390. Apply alert, Profile unsaved bar and Edit words bar measured 16 px at 1440 and 390 in light and dark. Auto Apply 67/67; Documents 254/254 |
| T-027 | Remaining 16 px filled boxes after continue-15 | Login ended banner, cover letter warning, saved search rows, Lab sample well, Lab preview iframe and Documents reader text well measured 16 px at 1440 and 390 in light and dark. Auto Apply 67/67; Documents 254/254; Search 17/17 |
| T-028 | Remaining 12 px controls, disabled contrast and chat bubble | Selectable, nav, stepper and disclosure controls measured 12 px. Disabled Generate, Search, Send and Approve kept undimmed text: light 6.14:1, dark 10.85:1. Chat bubble 16 px. Auto Apply 67/67; Documents 254/254; Search 17/17 |
| T-029 | Fresh audit after continue-17 | Measured remaining recovery, DESIGN.md and PDF surfaces at 1440 and 390 in light and dark. SourceRail opacity 0.8 stayed above 4.5:1. No new in-scope defect. Auto Apply 67/67; Documents 254/254; Search 17/17 |
| T-030 | Fresh audit after continue-18 | Remasured remaining surfaces at 1440, 390 and 320 in light and dark, including not-found, login ended, Reader preview, Edit words and no-link Apply for me. No new in-scope defect. Production build exited 0. Auto Apply 67/67; Documents 254/254; Search 17/17 |
| T-031 | Commit, push and CI | `7b9cba1` on `origin/main`. CI succeeded: https://github.com/Lelekhoa1812/CVA/actions/runs/52334803726 |
| T-032 | Fresh audit after the ship | Remasured main journeys at 1440, 390 and 320 in light and dark. No new in-scope defect. Auto Apply 67/67; Documents 254/254; Search 17/17 |
| T-033 | Pressure audit of less-covered surfaces | Harbourline job, login ended, Paste dialog, 320 Home and Profile, QA PDF contact 9.25 pt and body at least 10.25 pt. Unauthenticated PDF 401. No new in-scope defect. Documents 254/254 |
| T-034 | Remaining-surface audit | Cover letter, Find jobs, My jobs, Settings, Resume Lab, Auto Apply Review and Profile at 1440 light and 390 dark. Panels 16 px, controls 12 px and 44 px. Signed-in export 200. No new in-scope defect. Documents 254/254 |
| T-035 | Empty-journey and download audit | Compare offers, What is working, Save from other sites, New jobs, not-found, login ended in light, and the QA document workspace at 1440 light and 320 dark. Word and one-column PDF 200. No new in-scope defect. Documents 254/254 |
| T-036 | Phone preview and reader audit | Document workspace at 390 light and dark. See the page 44 px/12 px, preview 16 px, preview top below the 57 px header. Reader preview read the QA PDF in one piece. Muted contrast 9.82 dark and 6.49 light. No new in-scope defect. Documents 254/254 |
| T-037 | Dialog and login-recovery audit | New document, Add a job, Photo, Edit words, compare versions, Copy a style, Resume Lab style picker, and dummy-password login recovery at 1440 light and 390 dark. Panels 16 px, controls 12 px and 44 px. Login recovery copy stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-038 | Library and account audit | Documents Rename and Delete, Settings, no-link job, Auto Apply Brief and Review, register form, and Home at 320. Panels 16 px, controls 12 px and 44 px. No-link recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-039 | Phone and reader audit | Cover letter and Find jobs at 320, Profile at 390 dark, Auto Apply Matches, Reader preview, and not-found. Panels 16 px, controls 12 px and 44 px. Reader preview read the QA PDF in one piece. No new in-scope defect. Documents 254/254 |
| T-040 | Job and Lab audit | Harbourline job, Compare offers, What is working, Save from other sites, Resume Lab at 320, and workspace Rename. Panels 16 px, controls 12 px and 44 px. Word copy 200. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-041 | Jobs and settings audit | My jobs at 320, New jobs at 390, Documents at 320, Settings at 1440, and Home at 1440 dark. Panels 16 px, controls 12 px and 44 px. One-column PDF 200. Account export 200. No new in-scope defect. Documents 254/254 |
| T-042 | Cover and Apply audit | Cover letter, Profile, Resume Lab, Find jobs, Auto Apply Apply step, and login. Panels 16 px, controls 12 px and 44 px. Empty Apply step offered Go to Review. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-043 | PDF and recovery audit | Workspace and mobile menu at 390, interview section, register, and unauth PDF, Word and calendar. Panels 16 px, controls 12 px and 44 px. Stored checks passed. Unauth recovery stayed. No new in-scope defect. Documents 254/254 |
| T-044 | Contrast and calendar audit | Home skip links and contrast, Cover letter at 390 dark, job date inputs, signed-in calendar, Documents at 1440 dark, and Home at 390 dark. Panels 16 px, controls 12 px and 44 px. Measured text above 4.5:1. No new in-scope defect. Documents 254/254 |
| T-045 | Ended-session audit | Login ended banner, Compare offers, What is working, New jobs at 320, Settings at 320, and Resume Lab at 390. Panels 16 px, controls 12 px and 44 px. Ended banner recovery stayed. No new in-scope defect. Documents 254/254 |
| T-046 | No-link recovery audit | No-link job, Find jobs at 390, Profile at 320, Auto Apply, workspace at 1440 dark, and Save from other sites. Panels 16 px, controls 12 px and 44 px. No-link recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-047 | Review and reader audit | Auto Apply Review, Documents, My jobs, Harbourline job, Resume Lab at 1440 dark, Cover letter at 320, Home at 320, Settings at 390, Compare offers, not-found, Reader preview, and login. Panels 16 px, controls 12 px and 44 px. Reader preview read the QA PDF in one piece. No new in-scope defect. Documents 254/254 |
| T-048 | Matches and workspace audit | What is working at 1440 dark, New jobs, Profile at 390, Cover letter, Find jobs, Auto Apply Matches at 390 dark, register, Documents at 390 dark, and workspace at 320. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-049 | Ended-banner and Apply audit | Login ended banner at 390 light, Cover letter at 390, Resume Lab at 390 dark, Profile at 1440 dark, Home at 1440, Settings at 1440 dark, Documents Rename, and Auto Apply Apply at 390 dark. Panels 16 px, controls 12 px and 44 px. Ended banner recovery stayed. Empty Apply step offered Go to Review. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-050 | Interview and preview audit | Harbourline interview at 1440 light, calendar recovery, Find jobs at 390 dark, workspace Chat at 1440 dark, Edit words, Compare offers at 1440 dark, What is working at 390 light, Auto Apply Brief at 1440 light, Home at 390 dark, Resume Lab at 1440 light, See the page at 390 light, and login at 390 dark. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Calendar recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-051 | Library and recovery audit | Documents at 1440 dark, My jobs at 390, Cover letter at 1440 dark, Profile at 390 dark, Settings at 390 dark, not-found, register at 390 light, Save from other sites, New jobs, Reader preview, Auto Apply Review at 390, and QA No Link Role. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. No-link recovery stayed. Unauth Word and one-column 401. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-052 | Home and Lab audit | Home at 390 dark, Resume Lab at 390 dark, Find jobs at 390 dark, Compare offers, What is working, Harbourline interview, calendar recovery, Edit words, login ended banner, Auto Apply Brief and Apply at 1440 dark, and Profile at 320 dark. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Ended banner and calendar recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-053 | Library and register audit | Documents at 1440 light, Settings at 1440 light, register at 390 dark, Cover letter, My jobs, Profile, not-found, Save from other sites, New jobs, Reader preview, Auto Apply Review and QA No Link Role at 390 light. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. No-link recovery stayed. Unauth Word, one-column and PDF 401. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-054 | Home and interview audit | Home, Resume Lab, Find jobs, Compare offers, What is working, Harbourline interview, calendar recovery, Edit words, login ended banner and Profile at 1440 dark, and Auto Apply Brief and Apply at 390 dark. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Ended banner and calendar recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-055 | Library and preview audit | Documents at 390 dark, Cover letter at 1440 light, Settings at 390 light, Profile at 320 dark, Auto Apply Matches at 1440 dark, workspace and phone preview at 320 dark, login ended banner at 390 light, My jobs at 1440 light, and Resume Lab at 390 light. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Ended banner stayed. Unauth Word, one-column and PDF 401. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-056 | Home and reader audit | Home at 390 light, Find jobs at 1440 light, Compare offers and What is working at 390 dark, Harbourline job at 1440 light, QA No Link Role at 1440 dark, Save from other sites, New jobs, not-found, register, Reader preview, and Auto Apply Apply at 1440 light. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. No-link recovery stayed. Reader preview read the QA PDF in one piece. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-057 | Settings and apply audit | Settings, Cover letter, Profile, Resume Lab, Documents, Edit words, calendar recovery, Auto Apply Brief, Matches and Review, and the login ended banner at 1440 dark. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Ended banner and calendar recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-058 | Home and phone audit | Home, Find jobs, Compare offers, What is working, Harbourline job, QA No Link Role, Save from other sites, New jobs, not-found, workspace and phone preview, Reader preview, Auto Apply Apply, and register at 390 light. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. No-link recovery stayed. Reader preview read the QA PDF in one piece. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-059 | Settings and apply light audit | Home, Settings, Cover letter, Profile, Resume Lab, Documents, Edit words, calendar recovery, Auto Apply Brief, Matches and Review, and the login ended banner at 1440 light. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Ended banner and calendar recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-060 | Home and phone dark audit | Home, Find jobs, Compare offers, What is working, Harbourline job, QA No Link Role, Save from other sites, New jobs, not-found, workspace and phone preview, Reader preview, Auto Apply Apply, and register at 390 dark. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. No-link recovery stayed. Reader preview read the QA PDF in one piece. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-061 | Settings and apply dark audit | Home, Settings, Cover letter, Profile, Resume Lab, Documents, Edit words, calendar recovery, Auto Apply Brief, Matches and Review, and the login ended banner at 1440 dark. Panels 16 px, controls 12 px and 44 px. Empty states offered the next step. Ended banner and calendar recovery stayed. QA PDF 200. No new in-scope defect. Documents 254/254 |
| T-062 | Owner-approved Lab and Documents holds | All skills print, cuts are named under the preview, links break at separators, original-line matching weighs shared facts. Notice checked at desktop and 390. Render 15/15, Documents 255/255 |
| T-063 | Print all lines that fit | Bullet limits apply only when the resume would not fit two pages. Long Creative cards split across pages. Render 17/17, Documents 255/255 |
| T-064 | Resume Lab page-break pressure test | Found large page-one gaps and stranded titles after full-length items; fixed. 1,000 renders clean apart from one rule-bound gap. Render 18/18, Documents 255/255 |
| T-065 | Cover letter PDF pressure test | Fixed lost text in long paragraphs and header overflow from long company names. Security PDF tests 6/6; lint, unit, search, ai, auto-apply, generate, security, jev pass |
| T-066 | Documents awkward-content pressure test | Fixed Ledger header collision and unbroken-word overflow in resume templates. Documents 256/256, lint 0 errors |

## ADR index

| ID | Status | Title |
| --- | --- | --- |
| D-001 to D-009 | see GOAL.md | Standing mission decisions |
| 0001 | accepted | 28 December owner scope |
| 0002 | accepted | Resume Lab body type floor of 9.5 pt |
| 0003 | accepted | Show omitted lines on a Documents version |
| 0004 | accepted | Gate two-column reading order page by page |
| 0005 | accepted | Omit an unchecked letter sentence with no clear sole-source match |
| 0006 | accepted | Bounded quality floors on the typed page plan |
| T-067 | Documents basic fallback | Reports its cuts and wraps over-wide words. Documents 257/257, lint 0 errors |
| T-068 | Documents basic fallback wording | Chosen languages printed, missing headline named, hand-edit notice tested. Documents 258/258, lint 0 errors |
| T-069 | Headline in the basic layout (owner approved) | Printed under the name. Documents 258/258, resume render 18/18, PDF security 6/6, lint 0 errors |
| T-070 | Basic fallback letter contacts | LinkedIn and website restored; hidden contacts stay hidden. Documents 259/259, lint 0 errors |
| T-071 | Basic fallback paper size (owner approved) | Letter resumes print on Letter. Documents 260/260, resume render 18/18, PDF security 6/6, lint 0 errors |
| T-072 | Workspace phone targets and alignment | Photo and Word now 44 px wide; wrapped Download PDF aligned. tsc, lint 0 errors, 390 and 1440 checked |
| T-073 | Phone-width target sweep | Job search All filter widened to 44 px; other measured pages and dialogs pass. tsc, lint 0 errors |
| T-074 | Blocked-request error state sweep | Resume Lab alert now announces the failure. tsc, lint 0 errors |
| T-075 | Production promotion | Blocked: live site returns 402 DEPLOYMENT_DISABLED. Nothing deployed |
| T-076 | Handover | Remaining work written in GOAL.md and handoff.md. Production still disabled on Vercel (402); nothing promoted. Nothing unapproved built |
| T-077 | Goal closed by owner | Closed 29 December without production promotion. Production still returns 402 DEPLOYMENT_DISABLED |
| T-078 | Stable API error codes (owner chose code) | Every error body has `error` and `code`; 71 routes checked at runtime. tsc 0 errors, lint 0 errors, security 6/6 suites |
| T-079 | Short last page stretch (owner chose stretch) | Coaching off only: block gaps and line spacing grow on a short last page, words and page count unchanged. Short one-page fills rise about 0.1 to 0.15; resume render 19/19 |
| T-080 | Defect clear-out before handover | Cover-letter repair now tells the person when it cuts wording; two-page stretch covered by a test; 15 lint warnings cleared. All 13 local suites pass, lint 0/0, tsc 0 errors, resume render 20/20 |
| T-081 | Takeover defect fixes and live proof eval | A shortened letter now reports cut wording; a discarded letter no longer does (guard not reproduced by a test); search stream 400 has a `code`; unused gradient rule removed; docs updated. New `evals/grounding-live`: 44 synthetic cases, 3 runs, 0 false drops, 18 of 90 unsupported runs kept, all actor or polarity reversals. All 13 local suites pass, tsc 0, lint 0 |
| T-082 | Proof override fix and stricter letter repair | A model doubt now stands unless the profile says the words in that order, without a dropped "no": live eval wrongly kept 18 of 90 unsupported runs before and 0 after, no true sentence dropped. A source swap now needs three shared words, or two that are most of the sentence: labelled sets wrong swaps 9 to 5 of 27, correct 10 to 9. Larger type on a short last page tried and dropped (ADR 0007). Profile and Auto Apply render without console errors |
