# Documents

`/documents` makes a resume or cover letter from a plain request ("one page, navy headings, projects first") and changes it when asked. The code is in `src/lib/documents`.

## How a request becomes a page

1. **Read the request.** Exact requests (page limit, colour, font, order, columns) are applied by code and need no model. The rest goes to a model as four narrow questions: what is wanted, the wording, the look, and what is wrong with the page.
2. **Write.** Names, employers, titles, dates and contact details are printed from the profile and cannot be changed by a model. Each new sentence names the facts it uses, and code checks its figures and terms against them.
3. **Print.** Chromium prints the page and tightens or opens the spacing to fit the page target.
4. **Check.** The finished PDF is read back: text and reading order, clipped text, contrast, text size and page count. A page that fails is never published as a design. A vision model then gives a second opinion on the look; it can ask for a change but cannot approve a failed page.
5. **Save.** Each result is a new version. Restore publishes a copy, so nothing is overwritten. The newest 30 and up to 20 pinned versions are kept.

## Limits

A turn uses at most 5 prints, 2 visual reviews, 12 model calls and 8 minutes of work. Progress is saved in MongoDB after each step, so a stopped function is carried on by the next request without a second version. There is no scheduler: a stopped run waits until someone opens the document.

If Chromium cannot start, the first version uses a basic layout and says so.

## Safety

Styles written by a model pass through allowlists in `sanitise.ts`: no links, scripts, hidden text or words added from a stylesheet. The browser has page scripts off, is offline, and gets a short list of environment variables with no secrets. Chromium's own sandbox cannot run inside a Vercel function, so the allowlists are the main protection there.

## Use in Auto Apply

The Brief's "Resume to send" copies the current PDF when an application is prepared and stores its SHA-256 with the approval. Changing or deleting the document later does not change what is sent.

## Tests

`npm run test:documents` needs a MongoDB on this machine (`DOCUMENTS_TEST_MONGO_URI`) and Chromium. `tests/documents/live.ts` tries real models with an invented person and is run by hand.
