# Auto Apply engine

This page is for developers. It describes the server side of Auto Apply in `src/lib/auto-apply/`. For the screens see [Auto Apply](auto-apply.md). For the browser part see [Application agent](application-agent.md). Routes are in the [API reference](../api-reference.md#39-auto-apply-sessions), and collections are in [Data models](../data-models.md#auto-apply).

## Contents

1. [Modules](#1-modules)
2. [Runs](#2-runs)
3. [The pipeline](#3-the-pipeline)
4. [Discovery](#4-discovery)
5. [Scoring](#5-scoring)
6. [Reading the employer's form](#6-reading-the-employers-form)
7. [Preparing an application](#7-preparing-an-application)
8. [Answers](#8-answers)
9. [Approval](#9-approval)
10. [Submission ledger](#10-submission-ledger)
11. [Autofill pack](#11-autofill-pack)
12. [Limits and constants](#12-limits-and-constants)
13. [Tests](#13-tests)
14. [Known gaps](#14-known-gaps)

## 1. Modules

| Module | Job |
|---|---|
| `engine.ts` | Runs: claim, heartbeat, search, score, save, select, prepare |
| `discovery.ts`, `ats-directory.ts` | Employer career boards, matching of roles and places, finding the employer's own posting |
| `ats.ts`, `ats-clients.ts` | Recognising application systems and reading their public data |
| `jd.ts` | Reading a full job description |
| `ranking.ts`, `fit.ts`, `seniority.ts` | Rule score, model score and level check |
| `ground-truth.ts`, `candidate.ts`, `user-context.ts` | What is known about the applicant |
| `prepare.ts`, `questions.ts`, `work-rights.ts`, `answering.ts` | Answers and the letter for one application |
| `resume-choice.ts` | The fixed copy of the resume |
| `inbox.ts` | One answer for the same question in many applications |
| `tracked-job.ts` | Starting or joining the application for one job in My jobs |
| `state.ts` | Stages, allowed moves, stalled runs |
| `approval.ts`, `approved-content.ts` | Approval rules and the check that nothing changed |
| `submission-ledger.ts`, `applied.ts` | One submission for each posting |
| `pack.ts`, `autofill-script.ts`, `submit-guard.ts` | The bookmark, its data and the block on submitting |
| `agent-run.ts`, `agent.ts`, `held-tabs.ts`, `chrome-session.ts`, `fill-field.ts`, `open-answers.ts`, `worker.ts` | The application agent |
| `routes.ts`, `persistence.ts`, `types.ts` | Ownership checks, events and request schemas |

## 2. Runs

- `claimRun` gives a run an id. It succeeds only if no other run is active, or the active one has been silent for 150 seconds.
- A heartbeat is written every 20 seconds.
- Every progress write names the run id. A run that was cancelled or replaced cannot write any more and stops at its next checkpoint.
- The work starts with `after()`, so the page gets its answer at once and then asks for progress.
- When a read finds a stalled run, it closes the run and says what to press.

## 3. The pipeline

```mermaid
flowchart TD
  A[Search career boards and job boards] --> B[Merge and remove duplicates]
  B --> C[Rule score for every role]
  C --> D[Read the employer form for the best 28]
  D --> E[Model score for those]
  E --> F[Guards and penalties]
  F --> G[Save roles, shortlist 62 and above]
  G --> H{Who picks?}
  H -- the applicant --> I[Wait for a choice]
  H -- the app --> J[Select up to the limit]
  J --> K[Prepare, 3 at a time]
  I --> K
  K --> L[Auto-approve if the rule is on]
```

Roles that were already saved are updated, but a run never overwrites the stage the applicant gave them.

**One job from My jobs.** `applyForTrackedJob` uses an application the person already has for the posting, in any session. Otherwise it makes a session with `leadId` set; a unique index allows one for each job. It then prepares only that job, with the same `preparePending`, approval and ledger as a search.

## 4. Discovery

Two searches run together:

- **Career boards.** `ats-directory.ts` lists employer boards on Greenhouse, Lever, Ashby and SmartRecruiters. All are read, 12 at a time, and up to 120 postings that match the role and place are kept.
- **Job boards.** The normal [job search](job-search.md) runs for up to 70 seconds. What it found by then is kept.

Rows are merged by title, company and city. A career-board posting wins over a job-board copy. A row with neither company nor place is dropped, and so is one in another place.

## 5. Scoring

1. **Rule score.** Starts at 35. Words shared with the search, the applicant's evidence and the "must mention" list add points. Missing or excluded words and skipped companies take points off.
2. **Model score.** The best 28 roles are scored against the profile, with reasons and gaps. A batch that fails keeps its rule score, held to 58 at most.
3. **Guards.** These apply after the model:

| Condition | Effect |
|---|---|
| No location | At most 61, so not shortlisted |
| Location does not match | At most 40 |
| Job-board role whose title does not match | At most 74 |
| Two or more levels above the applicant's roles | 15 to 30 points less |
| Two or more levels below | 10 to 25 points less |
| Different field, when Jev is on | 12 points less |

Roles with an excluded word or a skipped company are never shortlisted.

## 6. Reading the employer's form

`resolveJob` looks for the real form in this order:

1. The address already belongs to Greenhouse, Lever, Ashby or SmartRecruiters.
2. The job-board page links to one of them.
3. The company has a public board there with a posting of the same title. The match must reach 0.8.

If the form is read, `formSource` is `employer_schema`. If not, a standard question set is used and `formSource` is `standard`. `ats.ts` also recognises other systems, such as Workday and PageUp, so that the page can name them, but their forms cannot be read in advance.

All pages are fetched through `src/lib/net/public-url.ts`, which refuses private addresses.

## 7. Preparing an application

`prepareJobById` locks the role for up to 4 minutes, then:

1. reads the form again if it is not stored;
2. answers what it can from the profile, the standing answers and remembered answers;
3. sets sensitive questions and personal declarations aside for the applicant;
4. reads the full job description if the stored one is short;
5. writes the letter and the remaining answers at the same time;
6. checks the answers: each must match its question, and a choice must be one of the form's options;
7. fixes the resume copy, hashes the content and saves the draft.

The role moves to `prepared`, or to `needs_input` when a required answer is missing. The letter comes from `runCoverLetterAgent`. See [AI layer](../ai-layer.md#106-auto-apply-letters-srclibcover-letter-servicets).

If the application was deleted in the meantime, nothing is saved.

## 8. Answers

| Kind of question | Answered from |
|---|---|
| Name, email, phone, links | Profile |
| Location, GitHub, salary, notice, work rights, sponsorship, relocation, hybrid | Remembered answer or standing answer. Never written by a model |
| Five days in the office | Left to the applicant, even if hybrid is fine |
| Worked here before | Compared with the employers in the profile |
| Diversity | A remembered answer, otherwise the option to decline |
| Consent to privacy, terms or a background check | The standing consent, if given |
| Any other declaration | The applicant |
| Being contacted about other roles | Left unticked |
| Experience and motivation | A model, from the profile and the advert |

Every answer keeps its source, a confidence and a note. A written answer that could be sent without you reading it is checked against the CV first: code refuses figures and certifications the CV does not have, then a second model call must say the CV backs it. A failed check clears the answer. When Jev may see profile text, it can clear one too. Neither ever fills one in.

## 9. Approval

An approval needs a draft with no missing answers. It is an atomic move from `prepared` to `approved`, and it stores the hash of the resume, letter, answers and address.

`autoApproveReady` applies the same step without a click when the fit reaches `autoApproveMinFit`. It holds a draft back if:

- an answer is missing or the letter is empty;
- the letter has a claim to check, or there is any note for the applicant;
- a written answer has a confidence below 0.75;
- a model wrote an answer to a personal or sensitive question.

After an approval, `kickAgent` starts the agent on a local server, or leaves a request for the worker.

## 10. Submission ledger

`ApplicationSubmission` holds one row for each posting and account. A posting is identified by its address without tracking parts.

- The agent claims the posting before the first press that could send the form.
- A confirmed result becomes `submitted`. One without a confirmation becomes `uncertain` and is not tried again until the applicant says what happened.
- "I submitted it" and "Undo" write to the same ledger.
- A posting also counts as applied for when My jobs says so. Automatic selection skips postings that were applied for or are under way in another session.
- `trackApplied` copies the result to [My jobs](control-room.md).

## 11. Autofill pack

`buildAutofillPack` turns an approved draft into field names, labels and values. The bookmark and `npm run agent:fill` use the same in-page script.

- The script ignores submit buttons.
- A guard cancels submit events in the page. `agent:fill` also blocks requests that look like a submission.
- Packs over 24,000 characters are not put in the address.

## 12. Limits and constants

| Constant | Value | Where |
|---|---|---|
| Run budget | 270 s | `engine.ts` |
| Last moment to start preparing another application | 100 s into the run | `engine.ts` |
| Hard end for preparation | 285 s | `engine.ts` |
| Roles read and scored by a model | 28 | `engine.ts` |
| Shortlist score | 62 | `engine.ts` |
| Applications prepared at once | 3 | `engine.ts` |
| Preparation lock | 4 min | `state.ts` |
| Silent run counts as stalled | 150 s | `state.ts` |
| Submissions a day | 25, or `AUTO_APPLY_AGENT_DAILY_CAP` | `agent-run.ts` |
| Waiting tabs | 8 | `held-tabs.ts` |

## 13. Tests

`npm run test:auto-apply` covers the rules, `npm run test:security` the approval rules, `npm run test:ledger` submissions with a database, and `npm run test:agent` whole forms. See [Testing](../testing.md).

## 14. Known gaps

- A run that needs longer than its budget has to be continued by the applicant. There is no queue.
- The directory of employer boards is a fixed list in the code.
- `filters.seniority`, `salaryMin`, `salaryMax` and `workRights` are stored but not used for search or scoring.
- A combined change to a stage and an answer writes the stage first. If the answer is then refused, the stage has already changed.
- `AutoApplyUploadedFile` has no reader or writer.
