# CV Assistant API reference

This document lists 70 API paths and one catch-all under `cv-assistant/src/app/api/**/route.ts`. Examples assume `npm run dev`, the app on `http://localhost:3000`, and `NEXT_PUBLIC_BASE_PATH` unset.

## Contents

1. [Conventions](#1-conventions)
2. [Route summary](#2-route-summary)
3. [Routes](#3-routes)
4. [Known gaps](#4-known-gaps)

## 1. Conventions

### 1.1 Base path

Routes are served under `/api/...` on the app origin. With `NEXT_PUBLIC_BASE_PATH=/cva`, every route moves to `/cva/api/...`. The client adds the base path in `src/lib/client.ts`.

### 1.2 Sign-in

Sign-in uses one cookie. There are no bearer tokens and no API keys.

| Item | Value |
|---|---|
| Cookie | `auth_token`: `HttpOnly`, `SameSite=Lax`, `Path=/`, 7 days, `Secure` in production |
| Token | JWT signed with `JWT_SECRET` (HS256) |
| Payload | `userId`, `username` and `version`, the account's session version |

- Each route checks the session itself with `getSession` in `src/lib/auth-session.ts`. The token is accepted only while the account exists and its session version still matches.
- A request that changes something always checks the database. For `GET` and `HEAD`, a server instance remembers the version for 5 seconds.
- Changing the password, or signing out other devices, raises the session version. Every older token then stops working. Deleting the account has the same effect.
- Plain sign-out only clears the cookie in that browser. A copied token stays valid until it expires or the session version changes.
- Every query includes the signed-in user's id, so another person's id returns `404`.
- The routes that need no sign-in are `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/register` and the catch-all.

### 1.3 Middleware

`src/middleware.ts` refuses a state-changing API request that a browser says came from another site: `403` `Cross-site request refused`. It does not check the token for API routes. Pages without the cookie redirect to `/login`. If the guard itself throws, pages go to `/login` and API calls return `401`.

### 1.4 Requests and responses

- Requests and responses are JSON unless a route says otherwise.
- PDF, PNG and streamed responses are marked in the route tables.
- Routes that start long work return `202` and carry on with `after()`. Clients poll a `GET` route for progress.

### 1.5 Errors

Every error body is `{ "error": "...", "code": "..." }`. `error` is a sentence for a person and may change. `code` is fixed and comes from the status:

| Status | `code` |
|---|---|
| 400 | `bad_request` |
| 401 | `unauthorized` |
| 403 | `forbidden` |
| 404 | `not_found` |
| 405 | `method_not_allowed` |
| 409 | `conflict` |
| 413 | `payload_too_large` |
| 415 | `unsupported_media_type` |
| 422 | `unprocessable` |
| 428 | `precondition_required` |
| 429 | `rate_limited` |
| 500 | `server_error` |
| 502 | `bad_gateway` |
| 503 | `unavailable` |
| 504 | `gateway_timeout` |

Any other 4xx is `client_error` and any other 5xx is `server_error`. Branch on `code`, not on `error`. These errors can come from many routes and are not repeated below.

| Status | Text | When |
|---|---|---|
| `400` | `Request body must be valid JSON.`, `Request body must be a JSON object.` or `Could not read the request body.` | The shared body reader could not use the body |
| `400` | `Invalid request.` with `issues`, a list of field paths | The body does not match the route's schema |
| `401` | `Please sign in again.` or `Unauthorized` | No valid session |
| `413` | `Request body is too large.` | The body is over the route's limit. The default limit is 1,000,000 bytes |
| `429` | `Too many requests. Please wait and try again.` | Rate limit, with a `Retry-After` header |
| `500` | `Something went wrong on our side. Nothing was lost; please try again.` | Unexpected failure in a route that uses `withSession` |

An unexpected failure in the other routes returns the framework's own `500`, which is not JSON.

### 1.6 Rate limits

Limits are counted per account and per minute unless noted. Counters live in MongoDB, so server instances share them; if the database is unavailable, each instance counts in memory. Routes with the same bucket name share one counter.

| Bucket | Routes and limit |
|---|---|
| `letter` | cover letter, employer question and Auto Apply letter rewrite: 10 |
| `resume` | generate resume: 20 |
| `resume-rewrite` | rewrite one item: 60 |
| `enhance` | profile writing help: 60 |
| `clarify` | clarification questions: 20 |
| `ats` | keyword report on a pasted advert or a tracked job: 20 |
| `documents` | new document and new message: 10 |
| `import` | CV import: 10 |
| `search` | job search: 8 |
| `intake` | search questions: 30 |
| `pdf` | cover letter PDF: 20 |
| `profile` | profile save: 30 |
| `run` | Auto Apply run: 6 |
| `agent` | application agent: 6 |

Other limited routes state their limit in section 3. Sign-in, registration, password, deletion and export limits use longer windows.

## 2. Route summary

"Max" is `maxDuration` in seconds. A dash means the platform default applies.

| Method | Path | Sign-in | Purpose | Max |
|---|---|---|---|---|
| `POST` | `/api/auth/login` | No | Sign in | - |
| `POST` | `/api/auth/logout` | No | Clear this browser's cookie | - |
| `POST` | `/api/auth/register` | No | Create an account and sign in | - |
| `GET`, `DELETE` | `/api/account` | Yes | Read the username, or delete the account | 300 |
| `GET`, `PATCH`, `DELETE` | `/api/account/answers` | Yes | Saved application answers | - |
| `GET` | `/api/account/export` | Yes | Download all account data | 120 |
| `POST` | `/api/account/password` | Yes | Change the password | - |
| `GET`, `PUT` | `/api/account/preferences` | Yes | Job preferences used by fit checks | - |
| `DELETE` | `/api/account/sessions` | Yes | Sign out every other device | - |
| `GET`, `PUT` | `/api/profile` | Yes | Read or save the profile | 120 |
| `POST` | `/api/ocr` | Yes | Import a CV from text, PDF or DOCX | 120 |
| `POST` | `/api/ocr/parts` | Yes | Send one part of a CV over 3.5 MB, for a later import | - |
| `POST` | `/api/enhance` | Yes | Writing help for a profile section | 60 |
| `GET`, `POST` | `/api/documents` | Yes | List or create documents | 300 |
| `POST` | `/api/documents/look` | Yes | Describe the design of an uploaded PDF or image | 90 |
| `GET`, `PUT`, `DELETE` | `/api/documents/photo` | Yes | Get, replace or delete the user's document photo | - |
| `GET`, `PATCH`, `DELETE` | `/api/documents/[id]` | Yes | Read, rename or delete a document | 300 |
| `POST` | `/api/documents/[id]/duplicate` | Yes | Copy a document | - |
| `POST` | `/api/documents/[id]/messages` | Yes | Ask for a change | 300 |
| `GET` | `/api/documents/[id]/runs/[runId]` | Yes | Progress of one turn | 300 |
| `POST` | `/api/documents/[id]/runs/[runId]/cancel` | Yes | Cancel a turn | - |
| `GET` | `/api/documents/[id]/versions` | Yes | List or compare versions | - |
| `PATCH` | `/api/documents/[id]/versions/[versionId]` | Yes | Pin or unpin a version | - |
| `GET` | `/api/documents/[id]/versions/[versionId]/pdf` | Yes | Version PDF | - |
| `GET` | `/api/documents/[id]/versions/[versionId]/copy` | Yes | Word or one-column PDF copy | 120 |
| `GET` | `/api/documents/[id]/versions/[versionId]/reader` | Yes | Extracted text and reading-order warnings | 60 |
| `GET`, `POST` | `/api/documents/[id]/versions/[versionId]/words` | Yes | Locate editable text or save edited wording | 120 |
| `GET` | `/api/documents/[id]/versions/[versionId]/pages/[page]` | Yes | Page picture | - |
| `POST` | `/api/documents/[id]/versions/[versionId]/restore` | Yes | Go back to a version | - |
| `POST` | `/api/generate-resume` | Yes | Resume Lab PDF | 120 |
| `POST` | `/api/resume/enhance-targeted` | Yes | Rewrite one resume item | 60 |
| `POST` | `/api/generate/clarifications` | Yes | Questions before a draft | 60 |
| `POST` | `/api/generate/cover-letter` | Yes | Write a cover letter | 300 |
| `POST` | `/api/generate/cover-letter/pdf` | Yes | Cover letter PDF | 60 |
| `POST` | `/api/generate/employer-question` | Yes | Answer an employer question | 300 |
| `POST` | `/api/generate/select` | Yes | Rank profile evidence for an advert | 60 |
| `POST` | `/api/ats-match` | Yes | Keyword report for a pasted advert | 60 |
| `GET`, `POST` | `/api/jobs` | Yes | List or track jobs | - |
| `POST` | `/api/jobs/import` | Yes | Read a job from a link or text | 60 |
| `GET`, `PATCH`, `DELETE` | `/api/jobs/[id]` | Yes | Read, change or stop tracking a job | 60 |
| `POST` | `/api/jobs/[id]/apply` | Yes | Start or open the application for a job | 300 |
| `GET` | `/api/jobs/[id]/calendar` | Yes | Calendar file for a date | - |
| `GET` | `/api/jobs/outcomes` | Yes | Replies and interviews by resume and board | - |
| `POST` | `/api/jobs/[id]/fit` | Yes | Fit check | 120 |
| `POST` | `/api/jobs/[id]/match` | Yes | Keyword report for a job | 60 |
| `POST`, `PATCH` | `/api/jobs/[id]/interview` | Yes | Interview questions and notes | 180 |
| `POST` | `/api/jobs/[id]/interview/practice` | Yes | Feedback on a typed answer | 120 |
| `POST` | `/api/search/jobs/stream` | Yes | Search the job boards | 300 |
| `POST` | `/api/search/advanced-sequential` | Yes | Next search question | 60 |
| `GET` | `/api/searches` | Yes | Recent searches | - |
| `PATCH` | `/api/searches/[id]` | Yes | Switch alerts for a search on or off | - |
| `GET` | `/api/searches/alerts` | Yes | How many new jobs are waiting | - |
| `GET`, `POST` | `/api/searches/new` | Yes | New jobs from alerts, and marking them as seen | - |
| `GET` | `/api/cron/sweep` | `CRON_SECRET` | Finish stopped work and check alerts | 300 |
| `GET`, `PUT` | `/api/auto-apply/preferences` | Yes | Standing answers | - |
| `GET`, `POST` | `/api/auto-apply/session` | Yes | List or create sessions | - |
| `GET`, `PATCH`, `DELETE` | `/api/auto-apply/session/[id]` | Yes | Session workspace and settings | - |
| `POST` | `/api/auto-apply/session/[id]/run` | Yes | Search, score and prepare | 300 |
| `POST` | `/api/auto-apply/session/[id]/cancel` | Yes | Stop the current run | - |
| `POST` | `/api/auto-apply/session/[id]/approve` | Yes | Approve or withdraw applications | 60 |
| `POST` | `/api/auto-apply/session/[id]/agent-run` | Yes | Start the application agent | 300 |
| `GET`, `POST` | `/api/auto-apply/session/[id]/open-questions` | Yes | Answer one question for many applications | - |
| `POST` | `/api/auto-apply/session/[id]/refresh-answers` | Yes | Refill answers from saved ones | - |
| `GET`, `PATCH` | `/api/auto-apply/job/[jobId]` | Yes | One application and its draft | - |
| `POST` | `/api/auto-apply/job/[jobId]/prepare` | Yes | Prepare one application | 300 |
| `POST` | `/api/auto-apply/job/[jobId]/cover-letter` | Yes | Rewrite the letter | 300 |
| `GET` | `/api/auto-apply/job/[jobId]/resume` | Yes | Prepared resume | - |
| `GET` | `/api/auto-apply/job/[jobId]/pack` | Yes | Approved application pack | - |
| `POST` | `/api/auto-apply/job/[jobId]/applied` | Yes | Record or undo a submission | - |
| `POST` | `/api/auto-apply/job/[jobId]/agent` | Yes | Run the local agent on one application | 300 |
| `GET` | `/api/auto-apply/job/[jobId]/agent/screenshot` | Yes | The agent's screenshot | - |
| `GET`, `POST`, `PUT`, `PATCH`, `DELETE` | `/api/[...path]` | No | JSON `404` for an unknown address | - |

## 3. Routes

Limits on text are in characters after trimming.

### 3.1 Sign-in

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `POST /api/auth/login` | `username` (1 to 64), `password` (1 to 200) | `{ ok: true }` and the cookie | `400` `Missing username or password`; `401` `Invalid credentials`; `500` `Server error`. In 15 minutes: 30 tries per address; 10 failed tries per username from one address; 100 failed tries per username from all addresses. A successful sign-in is not counted against the username. Body up to 4,000 bytes |
| `POST /api/auth/logout` | None | `{ ok: true }` | None |
| `POST /api/auth/register` | `username` (3 to 20 letters, numbers, `-` or `_`; case-sensitive), `password` (8 characters to 72 bytes) | `{ ok: true }` and the cookie | `400` names the rule that failed; `409` name taken, usually with up to 3 `suggestions`; `500` `Server error`. 10 per address in an hour |

```bash
curl -i -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"username":"demo_user","password":"your-password"}' \
  http://localhost:3000/api/auth/login
curl -b cookies.txt http://localhost:3000/api/profile
```

### 3.2 Account

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `GET /api/account` | None | `{ username }` | |
| `DELETE /api/account` | `password`, `confirm` (the username) | `{ ok: true }`, cookie cleared | `400` `Enter your password and username.` or `The username does not match.`; `403` `That password is not right.` 8 tries in 15 minutes, shared with password change |
| `GET /api/account/answers` | None | `{ answers: [{ _id, questionPattern, answer, updatedAt }] }` | Newest 500 |
| `PATCH /api/account/answers` | `id`, `answer` (1 to 5,000) | `{ ok: true }` | `400` `Write an answer first.`; `404` `Answer not found.` |
| `DELETE /api/account/answers` | Query `?id=` | `{ ok: true }` | `400` `Choose an answer to forget.`; `404` `Answer not found.` |
| `GET /api/account/export` | None | Streamed attachment `cv-assistant-data.json` | 5 an hour |
| `POST /api/account/password` | `current`, `next` (8 characters to 72 bytes) | `{ ok: true }` and a new cookie | `400` names the rule; `403` `Your current password is not right.`; `409` the password was just changed elsewhere. 8 tries in 15 minutes |
| `GET /api/account/preferences` | None | `{ preferences }` | |
| `PUT /api/account/preferences` | `jobTitles`, `preferredLocations`, `avoidLocations` (30 each, 1 to 120), `remoteOnly`, `salaryFloor`, `targetMin`, `targetMax` (0 to 5,000,000). Other fields are ignored | `{ preferences }` | `400` `Check the preferences and try again.` or `The lower end of your range is above the upper end.` |
| `DELETE /api/account/sessions` | None | `{ ok: true }` and a new cookie | |

- Deletion removes every record that carries the user's id, then the account. It sweeps again about 20, 90 and 280 seconds later, so work that was still running leaves nothing behind.
- The export leaves out the password hash and the session version. Stored files are replaced by a note.

### 3.3 Profile

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `GET /api/profile` | None | `{ profile, revision }` | |
| `PUT /api/profile` | The whole profile, and `baseRevision` (required once the profile has been saved) | `{ ok, profile, revision }` | `400` names the field; `404` `User not found`; `409` changed in another tab or device, with the saved `profile` and `revision`; `428` `baseRevision` is missing. Up to 60 projects and 60 experiences. Short fields 500 characters; summary, skills and languages 20,000. Body up to 1,000,000 bytes |
| `POST /api/ocr` | JSON `text` (100,000), JSON `uploadId`, `name` and `type` to join a split upload, or `multipart/form-data` with `file` (PDF or DOCX, 8 MB). The upload is read up to that size even when `Content-Length` is missing or short | `{ data }`, a draft profile. Nothing is saved | `400` `No text provided`, `No file` or `The upload is not valid.`; `409` the upload is incomplete or has expired; `413` too long or too large; `415` `Only PDF and DOCX files can be imported.`; `503` text import failed; `500` file import failed |
| `POST /api/ocr/parts?uploadId=&index=&total=` | Raw bytes of one part, at most 3,670,016 bytes (3.5 MB). `uploadId` is a UUID the browser makes; `total` is 2 or 3; `index` runs from 0 to `total` - 1 | `{ ok, index }`. The part is kept for about 10 minutes, and only one unfinished upload is kept per person (sending part 0 of another clears the earlier one) | `400` `The upload part is not valid.` or `The upload part is empty.`; `413` `The upload part is too large.`; `429` too many parts in a minute (30 per person); `500` part not saved |
| `POST /api/enhance` | `type`, `name`, `description`, `mode` (`enhance` or `explore`), `context` | `{ enhancedDescription, message, unchanged? }` | `400` `Missing required fields` or `Missing education, project, or experience context`; `500` `Failed to enhance description`. Body up to 200,000 bytes |

- A CV file up to 3.5 MB is sent in one `POST /api/ocr` request. A larger file (up to 8 MB) is cut into parts of 3.5 MB or less, each sent to `POST /api/ocr/parts`. The app then sends `POST /api/ocr` with the `uploadId`, `name` and `type`, and the server joins the parts and runs the same checks as a direct upload. The whole split upload counts once against the import limit (10 a minute); the parts have their own limit. Parts are removed once joined, whether the join succeeds or fails.
- A profile that has never been saved can be saved without `baseRevision`. After that, a save without it returns `428` and a save with an old one returns `409`. The profile page then merges its unsaved edits onto the saved profile and lists any field changed on both sides. Saves that overlap are also ordered by the `profileSaves` counter on the account. A save tries 5 times before it returns `409`.
- Item summaries are written after the response, so they appear on a later read.
- `enhance` keeps the person's own wording, with `unchanged: true`, when the rewrite of an item adds a figure that is not in it. `mode` and `context` apply only when `type` is `skills` or `profile`.

### 3.4 Documents

See [Documents](features/documents.md) for how a turn works.

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `GET /api/documents` | Optional `?leadId=` (24 hex) | `{ documents }`, newest first. Each item includes `leadId` or `null` | Also picks up runs that stopped part way. `400` `That job is not valid.` |
| `POST /api/documents` | `kind` (`resume` or `letter`), optional `title` (120), `instruction` (4,000), `jobText` (20,000), `jobTitle` and `company` (200), `leadId` | `201` `{ id, runId }` | `404` `That job is no longer in your list.`; `409` 100 documents already. Body up to 120,000 bytes |
| `POST /api/documents/look` | Raw PDF, JPEG or PNG bytes | `{ look }` | `400` empty, `413` over 4,000,000 bytes, `422` unreadable or unsupported |
| `GET /api/documents/photo` | None | JPEG or `204` when no photo is saved | Private, no-store |
| `PUT /api/documents/photo` | Raw JPEG or PNG bytes | `{ saved: true }` | `400` empty, `413` over 4,000,000 bytes, `422` unusable image or under 150 pixels on either side |
| `DELETE /api/documents/photo` | None | `{ deleted: true }` | |
| `GET /api/documents/[id]` | None | `{ document }` with up to 80 versions, 40 turns and `profileChanged`. Each version lists `omitted` as `{ what, reason }`, including a source line the printed bullets do not tell, and a skill, study, language or summary that is no longer on the page | `404` `Document not found.` |
| `PATCH /api/documents/[id]` | `title` (1 to 120) | `{ document }` | `404` |
| `DELETE /api/documents/[id]` | None | `{ deleted: true }` | `404` |
| `POST /api/documents/[id]/duplicate` | None | `201` `{ id }` | `409` no finished version, or 100 documents already |
| `POST /api/documents/[id]/messages` | `instruction` (1 to 4,000) | `202` `{ runId }` | `409` still working on the last message. Body up to 24,000 bytes |
| `GET /api/documents/[id]/runs/[runId]` | None | `{ turn }` with status, step, progress and reply | `404`. Takes over a run whose worker stopped |
| `POST /api/documents/[id]/runs/[runId]/cancel` | None | `{ turn }` | A run that is already saving finishes |
| `GET /api/documents/[id]/versions` | Optional `?from=` and `?to=` | `{ versions }`, or `{ comparison: { changes, removed, added } }` | `404` `Version not found.` |
| `PATCH /api/documents/[id]/versions/[versionId]` | `pinned` | `{ pinned }` | `409` 20 pinned versions already; `404` |
| `GET /api/documents/[id]/versions/[versionId]/pdf` | Optional `?view` to show it in the browser | PDF attachment, not cached | `404` |
| `GET /api/documents/[id]/versions/[versionId]/copy` | `?as=docx` or `?as=plain` | Word or one-column PDF attachment | `400` unknown format, `404` unknown version |
| `GET /api/documents/[id]/versions/[versionId]/reader` | None | `{ lines, jumbled, missing }` | `404` unknown version |
| `GET /api/documents/[id]/versions/[versionId]/words` | None | `{ parts }` with editable text and its position | `404` unknown version |
| `POST /api/documents/[id]/versions/[versionId]/words` | `edits`, 1 to 200 entries with `id` (40) and `text` (2,000) | `201` `{ versionId, n }` | Body up to 200,000 bytes. `404` unknown version, `409` a line is missing, a run is active or a newer version exists, `422` wording cannot be rendered, `503` printer unavailable |
| `GET /api/documents/[id]/versions/[versionId]/pages/[page]` | `page` 1 to 9 | PNG, cached privately for a day | `404` `Page not found.` |
| `POST /api/documents/[id]/versions/[versionId]/restore` | None | `201` `{ versionId, n }` | `409` a change is in progress; `404` |

### 3.5 Resume Lab

`POST /api/generate-resume` returns the PDF itself.

| Field | Type and limit |
|---|---|
| `selectedStyle` | `style1` to `style5`, required |
| `selectedProjects`, `selectedExperiences` | Profile positions from 0, 100 each. Without coaching, 1 to 20 in total |
| `skills` | Text, 5,000 |
| `enhance` | Boolean |
| `qa` | Up to 40 `{ role, content }`; content 5,000 |
| `stylePreferences` | Style options |
| `contentEnhancementData` | Text per item, keyed `experience-0` or `project-0`; 10,000 each |
| `ai_coaching_enabled`, `job_description` | Coaching switch and advert (20,000) |

| Status | When |
|---|---|
| `400` | `Invalid resume generation payload.`, too many items, no items, or an advert too short for coaching (20 words) |
| `422` | The text has characters that the PDF fonts cannot draw. The message names them |
| `200` with `X-CV-Assistant-Resume-Untailored: true` | The AI could not be reached, so the resume is printed in the person's own words |
| `500` | Coaching failed, or `The PDF could not be generated.` |

Response headers give the page count, keyword score, density, item counts, font choice and whether the resume was cut to two pages. They start with `X-CV-Assistant-Resume-`. `X-CV-Assistant-Resume-Requested-Experiences` and `X-CV-Assistant-Resume-Requested-Projects` are the counts asked for before fit; the Selected headers are the counts that printed. Coaching has 75 seconds.

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `POST /api/resume/enhance-targeted` | `itemType` (`experience` or `project`), `itemName` (300), `originalContent` (20,000), `userPreferences` (`format`, `modifications` up to 1,000) | `{ enhancedContent, changed }`. `changed` is false, with the original text, when the rewrite added a figure or put the person in charge of something | `400` nothing to rewrite; `503` the model did not answer |

### 3.6 Letters and answers

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `POST /api/generate/clarifications` | `kind` (`cover-letter` or `employer-question`), `company`, `jobDescription`, `question`, `indices`, `answerStyle`, `idealWordCount` | `{ questions }`, 2 to 5. When the model fails: `{ questions: [], unavailable: true }` with `200` | `400` `Missing inputs` or `Input too long`; `413` `Request too large` for bodies over 100,000 bytes. 50 seconds |
| `POST /api/generate/cover-letter` | `company`, `jobDescription`, optional `indices`, `advancedMode`, `clarificationAnswers` | `{ coverLetter, reviewWarning?, fallback?, advancedFallback? }`. In Advanced Mode: `{ coverLetter, reviewWarning?, advancedTrace, indices, advancedMode: true }` | See below |
| `POST /api/generate/employer-question` | `question`, optional `company`, `jobDescription`, `idealWordCount`, `answerStyle`, `indices`, `advancedMode`, `clarificationAnswers` | As above, with `answer` in place of `coverLetter` | See below |
| `POST /api/generate/select` | `jobDescription` (20,000) | `{ indices, items, rankings }` | `400` `Missing jobDescription`. 30 a minute, 48 seconds |
| `POST /api/generate/cover-letter/pdf` | `coverLetter` (30,000), optional `company` | PDF | `400` `Missing coverLetter`; `413` `The cover letter is too long to export.`; `422` characters the fonts cannot draw. Body up to 200,000 bytes |

Limits for the two writing routes: company 300, advert 18,000, question 4,000, word count 100, style 300, and 30 `indices`.

| Status | Text |
|---|---|
| `400` | `Missing inputs`, `Missing question`, `Input too long` or `Invalid evidence selection`. The cover letter route also refuses an empty profile |
| `413` | `Request too large` for bodies over 100,000 bytes |
| `502` | Every model failed |
| `503` | `Unable to load your profile. Please try again.` |
| `504` | `Generation timed out. Please try again.` after 240 seconds |

Advanced Mode for a cover letter has 150 seconds. If it does not finish, the standard writer takes over, `advancedFallback` is `true`, and `reviewWarning` says so.

The PDF route sets `X-CV-Assistant-PDF-Size`, `X-CV-Assistant-PDF-Compressed`, `X-CV-Assistant-PDF-Preset` and `X-CV-Assistant-PDF-Within-512KB`.

### 3.7 Jobs

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `GET /api/jobs` | Optional `?scope=found`, or `?history=1` with optional `scope=tracked` or `scope=offers` and `cursor` | `{ jobs }` up to 1,000 tracked or 200 recent untracked jobs. History returns `{ jobs, nextCursor }` in pages of up to 50, ordered by ID descending. Edits do not change their page position. Results reflect the current stage as each page is read. | `400` for an invalid history scope or cursor |
| `POST /api/jobs` | `title` (200, required), `company`, `location` (200), `url`, `applyUrl` (2,000), `source` (60), `snippet` (2,000), `description` (40,000), `salary` (120), `stage`, `leadKey` (400) | `201` `{ job, already: false }`, or `200` with `already: true` | `400` names the field. Body up to 200,000 bytes |
| `POST /api/jobs/import` | `url` (2,000) or `text` (40 to 40,000) | `{ title, company, location, salary, url, description, problem }`. Nothing is saved | `400` `Add a link that starts with https://, or paste the job description.` 12 a minute, 50 seconds |
| `GET /api/jobs/[id]` | Optional `?full=1` to read the whole advert | `{ job, prep, fit, application }` | `404` `Job not found.` |
| `PATCH /api/jobs/[id]` | Any of `stage`, `notes` (10,000), `followUpOn` (`YYYY-MM-DD` or `null`), `interviewAt` (date and time with an offset, within two years, or `null`), `applicationUrl`, `title`, `company`, `location`, `description` | `{ job }` | `400` `Check the job details and try again.`; `404` |
| `DELETE /api/jobs/[id]` | None | `{ ok: true }` | `404` |
| `POST /api/jobs/[id]/apply` | `{}`, or `anyway: true` for an advert that looks closed | `{ sessionId, jobId }`. Writing goes on after the response | `422` with `code` `no_link` or `profile`; `409` with `code` `applied`, `withdrawn` or `closed`; `404`. 10 a minute |
| `GET /api/jobs/[id]/calendar` | `?event=follow-up` or `interview`; `cancel=1` for a cancellation of the date before the last change | An `.ics` file | `400`; `404` also when the job has no such date |
| `GET /api/jobs/outcomes` | None | `{ total, boards, resumes, unknownResume }` | |
| `POST /api/jobs/[id]/fit` | None | `{ fit }` | `404`. 12 a minute, 100 seconds |
| `POST /api/jobs/[id]/match` | None. The profile is compared with the job's advert | `{ report, description }` | `400` `We could not read the full advert. Paste the job description into this job first.`; `404` |
| `POST /api/jobs/[id]/interview` | None | `{ prep }`: up to 10 questions and 5 to ask them | `400` no description or no experience; `502` the questions could not be written; `404`. 6 a minute |
| `PATCH /api/jobs/[id]/interview` | `questionId`, `notes` (4,000) | `{ ok: true }` | `404` `Question not found.` |
| `POST /api/jobs/[id]/interview/practice` | `questionId`, `answer` (4,000) | `{ practice: { answer, at, feedback } }`. `feedback` has `worked`, `missing`, `improve`, `improveFrom` and `check` | `400`, `404`; `429` over 8 a minute and `503` no usable reply, both with `saved: true` because the answer is kept |
| `POST /api/ats-match` | `jobText` (80 to 40,000), optional `pdf` (base64, 4,000,000) | `{ report }` | `400` `Paste the full job description first.` or `That PDF could not be read.` |

- Stages are `saved`, `applied`, `interview`, `offer`, `rejected` and `withdrawn`.
- A job added by link joins the search result for the same posting. Adding a tracked job again never moves it back.
- Deleting a job stops tracking it. A job that did not come from a search is removed, with its interview notes and fit checks.
- A report holds `score`, `mustScore`, `matched`, `addable` (in the profile but not in this resume), `gaps` (not in the profile) and `basis` (`ai` or `words`). Without a PDF the report reads the profile.
- The fit check never replaces a description that was pasted or already read in full.

### 3.8 Search

`POST /api/search/jobs/stream` returns newline-delimited JSON.

| Field | Type and limit |
|---|---|
| `jobTitle`, `location` | Required, 200 |
| `filters` | `postedWithin` (`any`, `24h`, `3d`, `7d`, `14d`, `30d`), `workplaceMode` (`any`, `remote`, `hybrid`, `onsite`), `employmentType` (`any`, `full-time`, `part-time`, `contract`, `internship`) |
| `maxResultsPerSource` | 25, 50 or 100; default 50 |
| `selectedSources` | Any of `linkedin`, `seek`, `indeed`, `careerone`, `adzuna`, `talent`; at least one |
| `searchInstruction` | 1,200 |
| `instructionExpansion`, `advancedSearchSession` | Optional, from the search questions |

| Event `type` | Content |
|---|---|
| `status` | `phase` and `message` |
| `source-progress` | `source`, `status`, `pagesScanned`, `resultsFound`, optional `message`, `blockedReason` and `failureReason` |
| `result` | `result`, with `seenBefore`, `leadId` and `tracked` once it is saved |
| `complete` | `totalResults`, `blockedSources`, `elapsedMs` |
| `error` | `message`, optional `source`, `fatal` and `failureReason` |

A bad request returns `400` before the stream starts. Later errors arrive as events with status `200`.
When a board fails, `failureReason` can be `timeout` or `retries-exhausted`. A timeout ends that board's attempt. The search continues with the remaining boards.

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `POST /api/search/advanced-sequential` | `jobTitle`, `location`, `filters`, `selectedSources`, `searchInstruction`, `previousQuestions`, `previousAnswers` (5 each) | `{ question, isComplete, summary }` | `400` `Job title and location are required.` or `Too many previous questions.` Body up to 100,000 bytes |
| `GET /api/searches` | None | `{ searches: [{ id, request, totalResults, ranAt, alert }] }`: 6 different searches, plus any with an alert. `alert` is null or `{ newCount, checkedAt, quiet }` | |
| `PATCH /api/searches/[id]` | `alert` (true or false) | `{ ok: true }` | `404`; `409` when 5 searches already have alerts |
| `GET /api/searches/alerts` | None | `{ count }`. Also notes that the person opened the app | |
| `GET /api/searches/new` | None | `{ searches: [{ id, title, fresh, checkedAt, quiet, jobIds, jobs }] }` | |
| `POST /api/searches/new` | `seen: [{ id, jobIds }]` | `{ ok: true }` | `400` |

`GET /api/cron/sweep` needs `Authorization: Bearer <CRON_SECRET>`. It answers `202` at once and works afterwards, or `401`.

### 3.9 Auto Apply sessions

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `GET /api/auto-apply/preferences` | None | `{ preferences, hasProfile, profileName, agent }` | |
| `PUT /api/auto-apply/preferences` | Any of `workRights`, `requiresSponsorship`, `salaryExpectation`, `noticePeriod`, `currentLocation`, `willingToRelocate`, `hybridOk`, `howHeard`, `github`, `currentCompany`, `standingConsent` | `{ preferences }`. Only the fields that were sent are saved | `400` `Nothing to save.` or the first field error. Text up to 200 |
| `GET /api/auto-apply/session` | None | `{ sessions }`, 20 newest | |
| `POST /api/auto-apply/session` | `prompt` (1 to 4,000), `mode`, `filters`, `selectedGroundTruthIds` (100), `allowFullResumeContext` | `{ session }` | `400` first field error. 20 a minute |
| `GET /api/auto-apply/session/[id]` | None | `{ session, jobs, counts, phase, events }`; the last 40 events, oldest first | `404` `Session not found.` A stop nobody confirmed is closed. A search or preparation that has been silent long enough is carried on the same way the sweep does |
| `PATCH /api/auto-apply/session/[id]` | Any of the fields above; `filters` are merged | `{ session }` | `409` `Wait for the current run to finish before changing settings.`; `404` |
| `DELETE /api/auto-apply/session/[id]` | None | `{ ok: true }`. Removes the session with its roles, drafts, resume copies and events. The submission ledger, the tracker and saved answers stay | `409` a run, a preparation or the agent is working in it; `404` |
| `POST /api/auto-apply/session/[id]/run` | Optional `mode: "prepare"` | `202` `{ started: true }` | `409` a run is in progress; `400` `Select at least one role first.`; `404` |
| `POST /api/auto-apply/session/[id]/cancel` | None | `{ cancelled: true }` | `404` |
| `POST /api/auto-apply/session/[id]/approve` | `jobIds` or `all: true`; optional `undo` and `reviewedHashes` | `{ approved, skipped: [{ id, reason }] }` | `400` names the problem; `404` |
| `POST /api/auto-apply/session/[id]/agent-run` | Optional `force` | `202` `{ started, mode, approved }` | `409` the agent is not running, or nothing is approved; `404` |
| `GET /api/auto-apply/session/[id]/open-questions` | None | `{ groups }` | `404` |
| `POST /api/auto-apply/session/[id]/open-questions` | `key` (300), `value` (4,000), `remember` | `{ filled, stillOpen }` | `400` `Give an answer first.`; `404` |
| `POST /api/auto-apply/session/[id]/refresh-answers` | None | `{ updated }` | `404` |

Session `filters`:

| Field | Values |
|---|---|
| `location`, `seniority`, `salaryMin`, `salaryMax`, `workRights` | Text, 200 |
| `workplaceMode`, `employmentType`, `selectedSources`, `maxResultsPerSource` | As in search; default 25 results |
| `mustHaveKeywords`, `excludeKeywords`, `companyBlacklist` | 50 each, 100 characters |
| `applicationLimit` | 1 to 100, default 10 |
| `autoApproveMinFit` | 0 to 100; 0 turns automatic approval off |
| `applyMode` | `manual`, `agent_check` or `agent_submit` |
| `resumeDocumentId` | A document to attach; empty means a plain resume from the profile |

Approval can start the application agent when `applyMode` asks for it.

### 3.10 Auto Apply applications

All of these return `404` when the application does not exist.

| Route | Input | Output | Errors and limits |
|---|---|---|---|
| `GET /api/auto-apply/job/[jobId]` | None | `{ job, draft }`; `draft` can be `null` | |
| `PATCH /api/auto-apply/job/[jobId]` | Any of `stage` (`selected`, `skipped`, `shortlisted`, `discovered`), `coverLetterText` (8,000), `confirmCoverLetter`, `answers` (80 of `{ questionId, value, remember? }`, value 4,000) | `{ ok: true }` | `409` the move is not allowed, there is no draft, it can no longer be edited, or it is being changed elsewhere |
| `POST /api/auto-apply/job/[jobId]/prepare` | None | `{ outcome }` | `409` already approved or already being prepared; `502` with `outcome: "failed"`. 10 a minute |
| `POST /api/auto-apply/job/[jobId]/cover-letter` | Optional `advanced` | `{ coverLetter, mode, reviewWarning, fallbackNote, jdSource }` | `409` approved, not prepared, or changed meanwhile; `422` no evidence in the profile; `502` no letter. 250 seconds |
| `GET /api/auto-apply/job/[jobId]/resume` | None | PDF, or sandboxed HTML for older applications | `404` `This application has no resume yet. Use Re-prepare.` |
| `GET /api/auto-apply/job/[jobId]/pack` | None | `{ pack, text, applyUrl }` | `409` not approved, or changed after approval; `404` `No prepared application.` |
| `POST /api/auto-apply/job/[jobId]/applied` | One of `confirm`, `undo` or `notSent` | `{ stage }`, with `already: true` when it was recorded before | `400` `Confirm that you submitted this application.`; `409` the action does not fit the application's state |
| `POST /api/auto-apply/job/[jobId]/agent` | `mode` (`check` or `submit`, default `check`), optional `force` | `{ outcome }` | `404` `The local apply agent is not enabled on this server.`; `400` `Invalid agent request.` |
| `GET /api/auto-apply/job/[jobId]/agent/screenshot` | None | PNG, not cached | `404` `No screenshot.` or `The screenshot is no longer on disk.` |

### 3.11 Unknown addresses

`/api/[...path]` answers every other address under `/api` with `404` `Not found.` as JSON.

## 4. Known gaps

- The 5-second session memory belongs to one server instance. It is not shared.
- The two texts for `401` differ between routes. Clients should use the status.
- Most lists have a fixed limit. `GET /api/jobs?history=1` pages with `cursor` and `nextCursor`.
- There are no CORS headers, `OPTIONS` handlers, request ids or API versions.
