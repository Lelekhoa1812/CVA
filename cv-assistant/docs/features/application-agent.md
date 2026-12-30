# Application agent

The agent fills in employer application forms in its own Chrome window and, when the applicant chose that, sends them. It runs on the applicant's computer, never on the hosted site.

## Choosing how much it does

The Brief asks "How much should it do once an application is written?".

| Choice | Stored as | What happens |
|---|---|---|
| Apply for me | `applyMode: agent_submit`, `autoApproveMinFit: 62/70/80` | Complete drafts at or above the fit are approved, filled in and sent. |
| I approve, it applies | `agent_submit`, `0` | The applicant approves each one. The agent fills it in and sends it. |
| It fills in, I send | `agent_check`, `0` | The agent fills in the form and leaves the tab open. |
| I do it myself | `manual`, `0` | The applicant opens each form and uses the Autofill bookmark. |

## Running it

- With a local server: set `AUTO_APPLY_AGENT=true` in `.env`.
- With the hosted site: set `CVA_AGENT_USER` to the account's username in `.env` and run `npm run agent` in the project folder. The site leaves a request on the session; the worker takes it. Requests older than 12 hours are ignored.

Run one of the two at a time: Chrome allows one process per profile. The profile is in `~/.cv-assistant/chrome` and is separate from the everyday one, so sign-ins made there last.

## How one application goes (`agent.ts`)

1. Open the form, following an Apply button or pop-up when needed. The form can be in the page, a frame or an open shadow root.
2. Upload the approved resume, fill in the approved answers and read them back.
3. For a required field nobody was asked about, use a saved answer about the same subject. A written answer is used only with "Apply for me" (submit mode), at a confidence of 0.75 or more, only when every rule check passes and a second model check quotes the CV line that backs it (or it claims nothing about you), and never for a personal declaration or a sensitive fact. "No" and "0" are never written from silence, and names, figures, certificates and duties must be on the CV. Expect many questions to be left for you. A required drop-down or radio choice can be written the same way, and is entered only when it matches one of the form's options. If the check fails, the question is left for you. Everything entered is shown on the application.
3a. If the employer's page had already picked an answer, your saved answer replaces it and the agent reads the page back to confirm it took. A pre-picked answer you have no answer for stops the agent. A pre-ticked box you declined is unticked. A pre-ticked declaration or consent you did not give is never accepted.
3a2. A Yes or No the profile does not settle is never pre-picked. It joins "Answer once, apply to all" on Review and Apply, including questions only met on the employer's form. "Remember" is on for factual questions, and Settings lists what is remembered. Declarations and consents are answered on the form itself.
3b. The agent will not open or send on a LinkedIn, Seek or Indeed page, including after an Apply click or a redirect. A password change, reset or "sign out everywhere" stops work approved or started before it: those applications go back to review, and only your own approval sends them.
4. Press Next, up to 25 pages, or Submit on the last one. Then read the employer's confirmation.

## When it needs the applicant (`held-tabs.ts`)

A CAPTCHA, a sign-in or an unanswered question leaves the tab open with a note, and the agent goes on to other applications. It carries on by itself once the obstacle is gone and nothing has been typed for 8 seconds. If the applicant sends the form themselves, that is recorded. Up to 8 tabs wait at once. Ordinary answers typed there are remembered; declarations and sensitive facts are not.

## Rules that hold in every mode

- CAPTCHAs and bot checks are never worked around, and the browser is not disguised. A site that refuses automation is left to the applicant.
- LinkedIn, SEEK and Indeed are never opened by the agent.
- A posting is claimed in the submission ledger before the first press that could send it, so it is sent at most once. Before every press the agent checks again that the application is still approved. An attempt without a confirmation is "uncertain" and is not repeated until the applicant says what they found.
- The resume is a copy, made when the application is prepared: the document chosen in the Brief, or a plain one from the profile.
- The resume, letter and answers are hashed at approval. If any of them changes, nothing is sent.
- "It fills in, I send" blocks submit requests and submit events until the tab is handed over.
- At most 60 applications are sent a day (`AUTO_APPLY_AGENT_DAILY_CAP`), counted from the submission ledger, with a pause between them.
- If the agent stops part way, the next start or visit puts the application back: ready again if nothing could have been sent, otherwise "uncertain" for the applicant to check.

## Tests

`npm run test:agent` runs forms served from this machine. `npm run test:ledger` needs a disposable MongoDB in `TEST_MONGO_URI` and covers crashes, races, waiting tabs, the resume lock and worker requests.
