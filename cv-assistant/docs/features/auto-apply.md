# Auto Apply

Auto Apply finds roles, prepares an application for each one and helps you send it. You decide whether it sends applications or only fills them in. This page describes what a person sees. The [engine](auto-apply-engine.md) page describes how it works, and [Application agent](application-agent.md) describes the part that fills in forms.

Page: `/auto-apply`. Code: `src/app/auto-apply/page.tsx` and `src/components/auto-apply/`.

![Review step with the letter and approval](../../../imgsrc/auto-apply/review-job.png)

## Contents

1. [The four steps](#1-the-four-steps)
2. [Brief](#2-brief)
3. [Matches](#3-matches)
4. [Review](#4-review)
5. [Apply](#5-apply)
6. [Standing and remembered answers](#6-standing-and-remembered-answers)
7. [When something stops](#7-when-something-stops)
8. [Safety and privacy](#8-safety-and-privacy)
9. [Known limitations](#9-known-limitations)

## 1. The four steps

| Step | What you do | Opens when |
|---|---|---|
| Brief | Describe the role and choose how much is done for you. Search options and "Your usual answers" (standing answers) are folded below | Always |
| Matches | Look at ranked roles and choose which to prepare | Roles were found |
| Review | Check the answers and the letter, then approve | An application is prepared |
| Apply | Let the agent apply, or open the form and autofill it | An application is approved |

The page keeps each search. Earlier ones are listed under "Previous searches". An activity list shows what the current run did.

A job in [My jobs](control-room.md) can start here too, with **Apply for me**. It gets a session of its own with the settings of your last search, and never searches for other roles. If your last search was set to approve and send on its own, this application follows the same rule.

You need a profile with some content first. See [Profile](profile.md).

## 2. Brief

| Setting | Meaning |
|---|---|
| Role and location | An empty location means Australia |
| Who picks the roles | Let the app prepare the best matches, or choose them yourself |
| Maximum applications to prepare | 10 unless you change it |
| Resume to send | A document from [Documents](documents.md), or a plain resume from your profile. The copy is fixed when an application is prepared |
| How much it should do | Four choices, from "Apply for me" to "I do it myself". See [Application agent](application-agent.md#choosing-how-much-it-does) |
| Send on its own when the fit is | Only for "Apply for me": 80, 70 or 62 and above |
| Where to look | Employer career sites are always searched. Job boards can be switched on and off |
| More filters | Workplace, employment type, words the role must mention, words to exclude, companies to skip |

Standing answers, called "Your usual answers" on the page, are the personal questions that employers ask often: work rights, sponsorship, salary, notice period, location, relocation, hybrid work, GitHub address and consent to standard terms. They belong to your account. Each field is saved by itself, so two open tabs do not overwrite each other's fields.

## 3. Matches

Each role shows a fit score from 0 to 100, the reasons and the gaps. "Employer form read" means that the real application form was read, so the prepared answers match it. Other roles use a standard set of questions.

A score of 62 or more puts a role on the shortlist. If you pick the roles yourself, select them and press **Prepare**.

## 4. Review

For each prepared application you see:

- why it fits, and which resume will be sent;
- the answers, each with its source: your profile, a standing answer, a remembered answer or written by AI. Weak guesses are marked;
- questions that need you. When several applications ask the same question, you can answer it once for all of them;
- the cover letter, with notes about anything to check.

You can edit everything, rewrite the letter, or prepare the application again. Preparing again replaces your edits.

An application can be approved when no required answer is missing. After approval, its resume, letter and answers are fixed. **Withdraw approval** lets you edit again.

## 5. Apply

**With the agent.** It works through the approved applications in its own Chrome window. The page shows which one it is on, which are waiting for you, and what the employer's page said at the end. If a result is unclear, the page asks what you found and does not try again until you answer.

**By yourself.**

1. Drag the Autofill bookmark to your bookmarks bar once.
2. Press **Open form & copy pack**. The form opens in a new tab and the answers are copied.
3. Click the bookmark on the form. It fills in what it can and marks what is left.
4. Check the form and press the employer's button yourself.
5. Press **I submitted it**.

Applications that are sent also appear in [My jobs](control-room.md), with a follow-up date a week later.

## 6. Standing and remembered answers

When you tick **Remember this answer**, it is used for similar questions in other applications. Answers that you typed for a form in the agent's window are remembered too, except personal declarations and sensitive facts.

Remembered answers are listed in `/settings`, where you can remove them. Saving standing answers also fills them into applications that were waiting for them.

## 7. When something stops

| What you see | What to do |
|---|---|
| The last search stopped early | Press Search again |
| The last run stopped early | Open Matches and press Prepare |
| More applications are queued | One run starts new applications for about 100 seconds. Press Prepare for the rest |
| The agent is not running on your computer | Start `npm run agent`. See [Application agent](application-agent.md#running-it) |
| The cover letter could not be written | Press Re-prepare, or write it yourself |

**Stop** ends a run at its next checkpoint. Roles that were found stay.

## 8. Safety and privacy

- Work rights, salary, relocation, sponsorship and similar facts come only from you. They are never guessed.
- Personal declarations, such as a criminal record, a licence or a clearance, are left for you.
- Optional diversity questions are answered with the "prefer not to say" option when there is one.
- The bookmark runs in your own tab. It does not press Submit and does not solve CAPTCHAs.
- The answers pass to the form in the part of the address after `#cva=`, which browsers do not send to the server. Scripts on the employer's page could read it, and it can stay in your browser history. Long packs go only through the clipboard. Clear the clipboard afterwards if you share the computer.
- LinkedIn, SEEK and Indeed are never opened by the agent.

## 9. Known limitations

- The Seniority filter is saved but does not change the search or the score. Seniority is judged from the job titles in your profile.
- Preparing again replaces your edits without asking.
- "Do you have relatives here?" is filled in with "No" and a note, unless you have a remembered answer. Check it.
- A remembered answer can be reused for a question that is worded in a similar way. Check answers that are marked as remembered.
- Many employers use forms that cannot be read in advance. Their questions are known only when the form is open.
