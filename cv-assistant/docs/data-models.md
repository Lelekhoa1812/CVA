# CV Assistant data models

The app stores everything in one MongoDB database named `cv_assistant`, through Mongoose models in `src/lib/models/`. The schema files are the source of truth for every field and default. This document explains what each collection is for, how they relate, and the rules that are easy to miss.

## Contents

- [Model index](#model-index)
- [Relationships](#relationships)
- [Conventions](#conventions)
- [Identity and profile](#identity-and-profile)
- [Jobs and search](#jobs-and-search)
- [Documents](#documents)
- [Auto Apply](#auto-apply)
- [Models with no writer](#models-with-no-writer)
- [Indexes](#indexes)
- [Retention and ownership](#retention-and-ownership)

## Model index

| Model | Collection | Holds |
|---|---|---|
| `User` | `users` | Account, profile and standing answers |
| `UserContext` | `usercontexts` | Job preferences and facts used by search and fit checks |
| `JobLead` | `jobleads` | Search results and tracked jobs |
| `SearchCampaign` | `searchcampaigns` | One record per search |
| `JobEvaluation` | `jobevaluations` | Fit checks |
| `InterviewPrep` | `interviewpreps` | Interview questions and notes for a job |
| `ApplicationEvent` | `applicationevents` | Log of what happened to a job |
| `CareerDocument` | `careerdocuments` | A resume or letter in Documents |
| `DocumentVersion` | `documentversions` | Finished pages of a document |
| `DocumentRun` | `documentruns` | One message and the work it started |
| `AutoApplySession` | `autoapplysessions` | One Auto Apply brief and its run |
| `AutoApplyJobCandidate` | `autoapplyjobcandidates` | A role found in a session |
| `AutoApplyApplicationDraft` | `autoapplyapplicationdrafts` | The prepared letter, answers and resume |
| `AutoApplyEvent` | `autoapplyevents` | Activity log of a session |
| `AutoApplyMemory` | `autoapplymemories` | Saved answers to application questions |
| `ApplicationSubmission` | `applicationsubmissions` | One record per posting that was, or may have been, applied to |
| `AutoApplyUploadedFile` | `autoapplyuploadedfiles` | No code writes it |
| `TailoringRun` | `tailoringruns` | No code writes it |
| `GeneratedArtifact` | `generatedartifacts` | No code writes it |

`CandidateFact.ts` and `StoryBankItem.ts` hold schemas that are embedded in `UserContext`. `registry.ts` loads every model, so that account export and deletion cover them all.

## Relationships

```mermaid
erDiagram
  User ||--o| UserContext : has
  User ||--o{ JobLead : owns
  User ||--o{ CareerDocument : owns
  User ||--o{ AutoApplySession : owns
  User ||--o{ AutoApplyMemory : saves
  User ||--o{ ApplicationSubmission : owns
  SearchCampaign }o--o{ JobLead : found
  JobLead ||--o{ JobEvaluation : scored_by
  JobLead ||--o| InterviewPrep : has
  JobLead ||--o{ ApplicationEvent : logs
  JobLead |o--o{ CareerDocument : written_for
  CareerDocument ||--o{ DocumentVersion : has
  CareerDocument ||--o{ DocumentRun : has
  AutoApplySession ||--o{ AutoApplyJobCandidate : holds
  AutoApplySession ||--o{ AutoApplyEvent : logs
  AutoApplyJobCandidate ||--o| AutoApplyApplicationDraft : has
```

MongoDB does not enforce these links.

## Conventions

- Every collection except `users` has a `userId`. Every query for a person's data filters on it.
- Most models have `createdAt` and `updatedAt`. `DocumentVersion` has only `createdAt`.
- `User` has no timestamps of its own. Its projects and experiences carry theirs.
- Fields of type `Mixed` are checked by the code that writes them, not by the schema.

## Identity and profile

### User

| Field | Notes |
|---|---|
| `username` | Unique and case-sensitive |
| `passwordHash` | bcrypt |
| `sessionVersion` | Goes up when the password changes or other devices are signed out. A token with an older version stops working |
| `profileSaves` | Counts profile saves. A save applies only if the counter is still what it read, so two that overlap cannot overwrite each other |
| `profile` | Contact details, one education entry (`major`, `school`, `studyPeriod`), `profileSummary`, `skills`, `languages`, `projects` and `experiences` |
| `autoApplyPreferences` | Standing answers for application forms. Each field is saved by itself |
| `autoApplyWorkerAt` | When the application agent on the person's computer last reported in |

- `skills` and `languages` are plain text.
- Each project and experience has a `description` that the person wrote and a `summary` that a model writes after a save.
- Experiences also keep `normalizedTimeTo` fields, which are used only to sort them.

### UserContext

One record per account. It is created on first use from the profile.

| Field | Notes |
|---|---|
| `targetRoles`, `archetypes`, `techStackPreferences`, `cultureSignals`, `proofPoints` | Read from the profile |
| `compensation`, `workPreferences`, `searchPreferences`, `controlRoomPreferences` | Job preferences. Settings edits them through `/api/account/preferences` |
| `scoreFloor`, `learnedExclusions`, `calibration`, `outreachPreferences` | Defaults that fit checks can read |
| `candidateFacts`, `storyBank` | Facts and stories. The live profile replaces the stored facts when a snapshot is loaded |

## Jobs and search

### JobLead

A search result and a tracked job are the same record. `track` is absent until the person tracks the job.

| Field | Notes |
|---|---|
| `dedupeKey` | Unique per account. It is the board's own id for a search result, `link:` and the posting address for a job added by link, or `manual:` and a hash |
| `campaignIds` | Searches that found it |
| `canonicalJobDescription` | The fullest description known. A pasted description is never replaced by a thinner page |
| `track` | `stage`, `notes`, `followUpOn` (a date such as `2026-01-31`), `interviewAt` (an exact moment), `resume` (`name` and `hash` of the one Auto Apply sent), `appliedAt`, `updatedAt`, `history` |
| `lifecycleState` | Where the record came from: `lead_found`, `enriched`, `scored` or `tracked`. The other values are not written |
| `liveStatus` | `unknown`, `active`, `expired` or `uncertain` |
| `fitScore`, `recommendation` | Copied from the latest fit check |

A job added by link is matched to an existing search result for the same posting, so there is one record. Moving a job to `applied` sets a follow-up a week later. `offer`, `rejected` and `withdrawn` clear it.

### SearchCampaign

The request, `status`, `totalResults`, `blockedSources`, `errorMessage` and times of one search. `alert` exists only while alerts are on: `key` (the search terms), `checkedAt`, `openedAt`, `newIds`, `shownIds` and `quiet`.

### JobEvaluation

One record per fit check: `fitScore`, `recommendation`, `dimensionScores`, `gapMap`, `matchedRequirements`, `reasoningSummary`, `nextActions` and `analysisSource`. A new check adds a record, and the app shows the latest. See [Career evaluation](career-evaluation-pipeline.md).

### InterviewPrep

One record per job: up to 10 `questions` with STAR notes, the person's own `notes` and the last `practice` answer with its feedback, and `askThem`. Writing new questions replaces the old ones.

### ApplicationEvent

A log with a `type` and a `payload`. Search and enrichment write it. Fit checks read it for past outcomes.

## Documents

See [Documents](features/documents.md) for how these are used.

| Model | Key fields |
|---|---|
| `CareerDocument` | `kind` (`resume` or `letter`), `title`, the job it is for, `currentVersionId`, `versionCounter`, and `activeRunId`, the one run that may change it |
| `DocumentVersion` | `n`, `content`, `design`, `facts` (a copy of the profile facts it used), `checks`, `review`, `engine` (`designed` or `basic`), `changes`, `warnings`, `pinned` and the `pdf` itself |
| `DocumentRun` | `instruction`, `status`, `step`, `progress`, `reply`, what it has `used`, its `state` checkpoint, and `owner` with `leaseUntil` |

- A version is not edited after it is published, apart from its pin. Drafts of a run that is still working have `status: candidate` and no number.
- `state` is cleared when a run ends.

## Auto Apply

### AutoApplySession

| Field | Notes |
|---|---|
| `leadId` | Set when the session was made for one job in My jobs |
| `prompt`, `filters` | The brief. `filters` fields are listed in the [API reference](api-reference.md#39-auto-apply-sessions) |
| `run` | `id`, `phase`, `message`, times and `stats` of the latest run. `stoppedAt` is set when the person stops it |
| `sessionGroundTruthSnapshot` | The profile facts used by the session |
| `agentRequest` | A request left for the application agent. It is ignored after 12 hours |
| `currentJobCandidateId` | The application prepared last. Nothing reads it |
| `uploadedResumeId`, `uploadedAdditionalDocumentIds` | No code writes them |

A session is deleted from **Previous searches**. Its candidates, drafts, uploaded files and events go with it. `ApplicationSubmission` rows stay, so the same posting is never applied to twice.

### AutoApplyJobCandidate

`status` holds the stage. Moves are checked by `src/lib/auto-apply/state.ts`.

| From | To |
|---|---|
| `discovered` | `shortlisted`, `selected`, `skipped`, `preparing` |
| `shortlisted` | `selected`, `skipped`, `discovered`, `preparing` |
| `selected` | `preparing`, `skipped`, `shortlisted`, `discovered` |
| `preparing` | `prepared`, `needs_input`, `failed`, `selected` |
| `needs_input` | `prepared`, `preparing`, `skipped` |
| `prepared` | `approved`, `needs_input`, `preparing`, `skipped` |
| `approved` | `applied`, `prepared`, `preparing` |
| `applied` | `approved` |
| `skipped` | `selected`, `shortlisted`, `discovered` |
| `failed` | `preparing`, `selected`, `skipped` |

Older records can hold `ready_for_review`, `submitted` or `manual_apply_recommended`. They are read as `prepared`, `applied` and `discovered`.

Other fields worth knowing: `leadId` (the job in My jobs, once known), `ats` (the employer's application system), `questions` (the form's questions), `fitScore`, `fitVerdict`, `scoredBy`, `stageHistory`, `preparingStartedAt` (a lock that lapses after 4 minutes) and `agent` (what the application agent last did).

### AutoApplyApplicationDraft

One per application: `coverLetterText`, `answers`, `letterClaims`, `riskNotes`, `applyUrl`, the resume (`resumePdf` for a designed one, `resumeHtml` for an older one, with `resumeName` and `resumeHash`) and `payloadHash`.

`payloadHash` covers the answers, letter, form address and resume. It is stored at approval. If any part changes, the application must be approved again.

### AutoApplyEvent

A `type`, a `message` and an optional `payload`. The session view shows the last 40.

### AutoApplyMemory

`scope` is `reusable_profile` for an answer the person asked to keep, or `session`. Settings lists and deletes the saved ones.

### ApplicationSubmission

Written before the agent presses Submit. The unique index on `userId` and `postingKey` is what stops a second submission.

| `state` | Meaning |
|---|---|
| `intent` | Submit was about to be pressed. If it stays this way, the process died, and it is treated as uncertain |
| `submitted` | The employer's page confirmed it, or the person said so |
| `uncertain` | No confirmation was seen. The agent does not try again until the person says what happened |

## Models with no writer

`AutoApplyUploadedFile`, `TailoringRun` and `GeneratedArtifact` are registered but no code creates or reads them. They are kept so that export and deletion still cover records from older versions.

## Indexes

Besides single-field indexes on `userId`, links and status fields:

| Collection | Index | Unique |
|---|---|---|
| `users` | `username` | Yes |
| `usercontexts` | `userId` | Yes |
| `jobleads` | `userId, dedupeKey` | Yes |
| `jobleads` | `userId, track.stage, track.updatedAt` and `userId, updatedAt` | No |
| `interviewpreps` | `userId, leadId` | Yes |
| `careerdocuments` | `userId, updatedAt` | No |
| `documentversions` | `documentId, n`, for numbered versions | Yes |
| `documentversions` | `runId, attempt`, for versions made by a run | Yes |
| `documentruns` | `documentId, createdAt` and `userId, status` | No |
| `autoapplysessions` | `userId, leadId`, when `leadId` is set | Yes |
| `autoapplyjobcandidates` | `sessionId, dedupeKey` | Yes |
| `autoapplyapplicationdrafts` | `sessionId, jobCandidateId` | Yes |
| `autoapplyevents` | `sessionId, createdAt` and `userId, type, createdAt` | No |
| `autoapplymemories` | `userId, scope, questionPattern` | No |
| `applicationsubmissions` | `userId, postingKey` | Yes |
| `applicationsubmissions` | `userId, similarKey` | No |

## Retention and ownership

- Nothing expires by itself. There are no TTL indexes.
- A document keeps its 30 newest versions and any pinned ones. An account can hold 100 documents.
- Deleting a document deletes its versions and runs.
- `GET /api/account/export` streams every record that carries the person's `userId`, without the password hash and session version. File contents are replaced by a note.
- `DELETE /api/account` removes every such record and then the account. Later passes, about 20, 90 and 280 seconds after, remove anything that running work saved in the meantime.
- The application agent keeps its Chrome profile and screenshots on the computer it runs on. Deleting the account does not remove those.
