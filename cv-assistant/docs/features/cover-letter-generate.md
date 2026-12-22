# Cover letters and employer answers

`/generate` writes a cover letter, or an answer to an employer's question, from your profile and a job description.

![Cover letter brief](../../../imgsrc/generate/overview.png)

## Contents

1. [Using it](#1-using-it)
2. [Where things are](#2-where-things-are)
3. [Choosing the evidence](#3-choosing-the-evidence)
4. [Optional questions](#4-optional-questions)
5. [Writing](#5-writing)
6. [Checking claims](#6-checking-claims)
7. [Copy and PDF](#7-copy-and-pdf)
8. [The Auto Apply writer](#8-the-auto-apply-writer)
9. [Known limitations](#9-known-limitations)
10. [Tests](#10-tests)

## 1. Using it

1. **Job brief.** Enter the company and paste the job description. Coming from a tracked job or a search result, both are filled in.
2. **Evidence.** Let the app choose from your profile, or tick the experiences and projects to use.
3. **Letter.** Press Generate. A few questions may appear first. Answer them or skip them.
4. Read the draft and any warning under it. Then copy it or export a PDF.
5. **Employer answer.** Paste a question from an application form. A word count and a style are optional.

If you generate again, you can bring back the earlier draft. Unfinished work is kept in the browser, and is removed when another account signs in.

## 2. Where things are

| Part | Code |
|---|---|
| Page | `src/app/generate/page.tsx`, `src/components/generate/` |
| Evidence and prompts | `src/lib/cover-letter.ts` |
| Input limits | `src/lib/generate/validation.ts` |
| Questions | `src/lib/generate/clarifications.ts` |
| Claim check | `src/lib/generate/claim-check.ts` |
| Advanced Mode | `src/lib/cover-letter-advanced.ts` |
| Letters for Auto Apply | `src/lib/cover-letter-service.ts` |
| Routes | [API reference, Letters and answers](../api-reference.md#36-letters-and-answers) |

Prompts, limits and checks are described in [AI layer, section 10](../ai-layer.md#10-prompts-and-guards).

## 3. Choosing the evidence

Each experience and project is one item. **Show the best matches** ranks them against the job and gives a reason for each. With manual curation on, only the ticked items are used, and at least one is needed. Study, summary, skills and languages are always available to the writer as background.

## 4. Optional questions

Before writing, a model can ask a few questions that would change the letter, such as which project to lead with. You can pick an option or write your own answer. What you write is treated as your own statement, so write only what is true. If the questions cannot be prepared, the letter is written without them.

## 5. Writing

| Mode | How | Time |
|---|---|---|
| Standard | One draft from the chosen evidence | Usually under a minute |
| Advanced | Plans what the advert asks for, picks evidence, writes, reviews and revises. Shows how it was written | A few minutes |

For a letter, Advanced Mode has 150 seconds. If it does not finish, the standard writer writes the letter and a note says so.

## 6. Checking claims

After writing, a model compares the draft with the evidence and your answers. If it finds a statement that nothing supports, the page shows a warning that quotes it. The letter is not changed. If the check cannot run, the page says so.

The check can miss things. Read every claim before you send a letter.

## 7. Copy and PDF

**Copy** puts the text on the clipboard. **Export PDF** makes an A4 letter with your name and contact details from the profile. Text with characters that the fonts do not have is refused with a message.

For a letter with its own design, use [Documents](documents.md).

## 8. The Auto Apply writer

[Auto Apply](auto-apply.md) uses `runCoverLetterAgent`, not the studio's writer. It has stricter rules, because nobody watches it:

- two drafts are written at the same time, and the first clean one is used;
- rules look for figures, tools, qualifications, employers, head counts and professions that the profile does not contain, and for text copied from the advert;
- sentences that fail are rewritten or removed. What is left is listed for the applicant and stops automatic approval;
- a thin profile gets a short letter built only from its own words, without a model.

## 9. Known limitations

- The studio's claim check is one model's opinion. It does not run the rules that Auto Apply uses.
- When Advanced Mode fails for an employer answer, the standard answer is used without a note.
- Letters are not stored on the server. They stay in the browser until you clear them.
- Letters are written in English. Auto Apply translates a profile in another language first. The studio gives it to the writer as it is.

## 10. Tests

`npm run test:generate` and `npm run test:auto-apply` cover prompts, questions, limits, cancellation and the rules. `npm run eval:letters` scores real letters from the Auto Apply writer. See [Testing](../testing.md).
