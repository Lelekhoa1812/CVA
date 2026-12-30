# Profile

The profile is the one place that holds your details, skills, experience and projects. Resumes, letters, fit checks and applications are written from it.

![Profile details](../../../imgsrc/profile/overview.png)

## Contents

1. [Using it](#1-using-it)
2. [Where things are](#2-where-things-are)
3. [Fields](#3-fields)
4. [Import](#4-import)
5. [Rewriting](#5-rewriting)
6. [Saving](#6-saving)
7. [Who uses the profile](#7-who-uses-the-profile)
8. [Known limitations](#8-known-limitations)
9. [Tests](#9-tests)

## 1. Using it

1. Import a PDF or DOCX, paste text, or type.
2. Check what was filled in. An import is not saved until you press Save.
3. Use **Enhance** on an entry to improve its wording, or **Explore** to draft a summary or skills from the rest of the profile.
4. Press **Save**.

A bar at the bottom shows unsaved changes. Removing an entry and rewriting text can be undone. Leaving the page with unsaved changes gives a warning. If the profile cannot be loaded, saving is switched off so that an empty form cannot replace it.

## 2. Where things are

| Part | Code |
|---|---|
| Page | `src/app/profile/page.tsx` |
| Load and save | `src/app/api/profile/route.ts` |
| Import | `src/app/api/ocr/route.ts`, `src/lib/profile-import.ts` |
| Rewriting | `src/app/api/enhance/route.ts`, `src/lib/resume/high-impact-rewrite.ts`, `src/lib/resume/text-section-prompts.ts` |
| Order of experience | `src/lib/experience-ordering.ts` |
| Telling other tabs | `src/lib/profile-sync.ts` |
| Model | `src/lib/models/User.ts` |
| Routes | [API reference, Profile](../api-reference.md#33-profile) |

## 3. Fields

| Group | Fields |
|---|---|
| Details | Name, email, work email, phone, website, LinkedIn, major, school, study period, languages |
| Summary | A short professional profile. Optional |
| Skills | Separated by commas or lines |
| Experience | Company, role, location, start, end, description |
| Projects | Name, description |

Each experience and project also has a short summary, which the app writes. Experience is sorted by date, the most recent first.

## 4. Import

| Source | Limit | How it is read |
|---|---|---|
| Pasted text | 100,000 characters | Sent to a model as text |
| DOCX | 8 MB | Text is taken out on the server |
| PDF | 8 MB, 12 pages | Text is taken out on the server. A page with little text or with pictures is also sent as an image, so scanned CVs work |

A model sorts the text into the fields. The result fills in the form. Check it: dates and names in scanned pages are the most likely to be wrong.

A locked or damaged PDF is refused with a message. The file itself is not stored.

Empty fields are filled in. Jobs and projects already in the profile are skipped and counted in the message. When the resume and the profile disagree on a detail such as the name or email, the page lists both and the person picks one, or takes all of the resume's at once (`src/lib/profile-merge.ts`).

## 5. Rewriting

- **Enhance** rewrites a description as short, concrete points. It is told to keep to the facts, and a rewrite of a description that adds a figure is not used.
- **Explore** drafts the summary or the skills from education, experience and projects.

Read each result before you save it.

## 6. Saving

- The page sends the revision that it loaded. If the profile has changed since, for example in another tab, the save is refused with `409` and a message. Nothing is overwritten. The page then loads the saved profile, keeps the unsaved edits on top and lists any part changed in both places, with **Keep mine** and **Use saved**. A save without a revision is refused with `428` once the profile has been saved before.
- **Undo** after an import removes only what the import added. Fields edited since keep the edit.
- If the session has ended, Save, Import, Explore and Enhance say to sign in, then try again. The page does not show the API word Unauthorized.
- A validation message, such as Enhance with an empty description, does not keep Try again from an earlier failed action.
- Saves that arrive at the same moment are put in order with a counter, `profileSaves`. A save that loses the race is tried again, up to 5 times, against the fresh profile.
- Summaries of new and changed entries are written after the answer, so they can appear a little later. If a model does not answer, the entry is still saved.
- Other open tabs are told to load the profile again.

## 7. Who uses the profile

| Feature | Uses |
|---|---|
| [Documents](documents.md) | All facts |
| [Resume Lab](resume-studio.md) | Entries that you pick, the summary and skills |
| [Cover letter](cover-letter-generate.md) | Entries and summaries, background and contact details |
| [My jobs](control-room.md) | Fit, keyword match and interview notes |
| [Auto Apply](auto-apply.md) | Contact details, employers, location, evidence for answers and letters |

Preferences such as target roles, salary and work mode are separate. They are set in `/settings` and stored in `UserContext`.

To take a copy of everything, or to delete the account, use `/settings`.

## 8. Known limitations

- There is one profile for each account, and no history of earlier versions.
- There is one school and one major. Put other study in the summary.
- Dates are free text. A date that cannot be read affects the order of experience.
- A rewrite of the summary or skills is not checked for added figures. Only descriptions are.
- Text from the profile goes to the model provider when a feature uses it.

## 9. Tests

`npm run test:unit` covers import and order. `npm run test:jobs` covers saving, overlapping saves, export and deletion. `npm run test:generate` covers rewriting and rendering.
