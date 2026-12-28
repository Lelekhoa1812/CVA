# Documents

`/documents` makes a resume or cover letter from a plain request ("one page, navy headings, projects first", or "a full-height navy sidebar with my skills, and my jobs on a timeline") and changes it when asked. The code is in `src/lib/documents`.

## How a request becomes a page

1. **Read the request.** Exact requests (page limit, colour, font, order, columns, contact details to hide) are applied by code and need no model. Each is read with the words before it (`negation.ts`), so "don't remove the email" keeps the email. When code cannot tell, the model decides. The rest goes to a model as four narrow questions: what is wanted, the wording, the look, and what is wrong with the page.
2. **Write.** Names, employers, titles, dates and contact details are printed from the profile and cannot be changed by a model. Each new sentence names the facts it uses, and code checks its figures (`figures.ts`) and names (`grounding.ts`, `known-names.ts`) against them. The same number in words or digits counts as the same. A sentence that fails twice goes back to the person's own wording. In a letter, the advertisement may be mentioned, but its tools and qualifications may not be claimed.
3. **Design.** The model writes a page plan, not HTML or CSS: rows, columns, blocks, colours, shapes and section name styles, as JSON (`planner.ts`). `layout.ts` reads it leniently and adds any section the plan forgot. A plan may also name a quality profile: ATS keeps one column, drops artwork and holds margins at 12.7 mm; Harvard keeps equal margins of at least 19.05 mm and drops artwork. Fit may tighten spacing but not those floors. A Harvard page stays equal on all four sides while it tightens. Languages can be a line, a list or tags. A job or project keeps its bullet even when it has only one line. `compose.ts` draws it, `art.ts` draws the shapes and icons, and code fills in every word. A new document gets two drafts from two models at once. Key numbers are printed only when one line of the profile holds them (`verifyStats`). A cover letter gets the plan of the newest resume, so the two match.
4. **Print.** Chromium prints each draft and tightens or opens the spacing to fit the page target. A restyle is tightened so that it does not add a page.
5. **Check.** The finished PDF is read back: text and reading order, clipped text, contrast against what is really behind each word, patterns under text, text size, large empty areas and page count. A one-column page must read in the same order as the content. A two-column page may read one page at a time, but the lines that appear once on that page must stay in order. A page that fails is never published as a design.
6. **Compare with the request.** The request is split into things a person could check ("skills on the right"). Code checks those it can on the plan (`checkAsk`), and a vision model answers one yes, partly or no question for each of the others. What is missing goes back to the designer, for at most three rounds, and the best page is kept. The reply names anything that is still missing. Wishes about the wording are checked the same way on the finished text (`checkWording`), so a claim that the profile does not support is refused out loud.
7. **Save.** Each result is a new version. Restore publishes a copy, so nothing is overwritten. The newest 30 and up to 20 pinned versions are kept. "Go back to version 3", "to the first one" or "to how it was before you removed that job" restores that version exactly. The workspace lists lines left out of the shown version, with the reason: space, relevance, or a request. A rewrite that tells two source lines in one bullet still used both. A source line the printed bullets do not tell is listed even if an older version did not store it. A skill, a study, a language or the summary that is no longer on the page is listed the same way. On a phone, **See the page** jumps to the preview and clears the sticky header, including before the first version exists. The library and the workspace name the job a document was made for. A job page lists the designed documents linked to that job.

A small change keeps what it does not mention: colours, fonts, the size of the name, section names and the paragraphs of a letter (`keepUnnamed`, `writeContent`). A smallest text size that was asked for is a floor for every line, also when the page is tightened. One language can be left out without the others.

Model replies are read by `lenient-json.ts`, which closes a missing bracket and splits an object where a key repeats. A reply that stops halfway is refused and asked for again.

## How a cover letter is checked

A new letter is written twice at the same time, once by the usual provider order and once with Matilda first. The draft with fewer faults that code can see is used: filler, borrowed figures, no role named, too short, or no person in it. A clean draft is used as soon as it arrives, so one slow provider does not hold the letter up.

`letter.ts` then judges every sentence by itself, because a warning beside a printed claim protects nobody:

1. A model copies the words of the profile that prove each sentence, and names the words nothing proves. Code then looks for those words in the profile, so a proof that was made up does not count and a true sentence is not lost to a false alarm.
2. Code looks for sentences that recite the advertisement ("Your role requires ...") or argue the fit ("This demonstrates my ability to ...").
3. What fails goes back to the writer once, with the reason, together with anything the person asked for that is missing and a note when the body is much shorter than the facts allow.
4. A sentence that still fails is replaced by a version that holds up, or left out. A sole cited profile sentence is used only when the overlap is already clear. Otherwise the sentence is left out. The reply says how many were left out.

A part of a letter whose proof check fails is asked once more of another model. If that fails too, code keeps only the sentences the profile nearly spells out, the older general check also runs and the version carries a warning. A sentence that only points back to a removed one ("It involved…") goes with it. For a letter in another language the model's judgement in step 1 stands alone, because the word lists in code read English.

When the failed sentences leave a thin letter, `fillLetter` adds lines from the profile that the letter has not told yet. When no model answers, `plainLetter` tells the whole letter that way, the work closest to the job first.

## Changes that code makes

- "20% shorter", "only the last ten years" and "drop the oldest job" are measured and done by code (`shortenFor`), and what goes does not come back with the next change.
- "Two pages please" is a target to reach as well as a limit. The reply says so when there is not enough text.
- Section names can be printed in 18 languages, or in English with the translation in brackets (`heading-words.ts`).
- The same piece of work told twice in one job is printed once.

## Changing words by hand

"Edit words" shows the finished page with each line pressable. The printed-line ring stays on the words. The press target is at least 44 px high, and a press opens the nearest line on that page. `words.ts` lists the lines a person may change and finds where each is printed. Names, employers, titles and dates are not in the list, because they come from Your Profile. `POST .../words` prints the changes as a new version without a model. The wording is kept exactly as typed and is not checked against the profile. It is refused when the page is no longer the current one, or while a request is running.

**Reader preview** shows the text application software would read. The box has a Close control, and Escape also closes it.

## Copies for forms and Word

- **One-column PDF** (`plain.ts`): the same words in one column, in the usual order. It is made once per version and stored with it.
- **Word** (`docx.ts`): a plain one-column `.docx` with real headings and lists. It does not copy a custom design.

## Photo

`DocumentPhoto` holds one photo for each person. The upload is drawn again from its pixels, so location and other hidden data are dropped. A photo goes on the page only when the request asks for one, and a later request keeps it until told to remove it. The model that checks finished pages sees the page with the photo on it. If the session has ended, opening the photo says to sign in, then try again. The photo box opens above the page.

## Copying a style

`look.ts` turns an uploaded page into words that the person can change before they are used. Code measures the colours and the filled areas, and a vision model describes the rest. The picture goes to the AI providers and is not stored by the app.

## Limits

The name check is a filter, not proof. It compares whole words and looks for well-known tools in lower case and at the start of a sentence. It can miss a rare tool written in lower case, or a claim made in the sentence after the one that names it. The second model check and the person's own reading come after it.

Up to 40 jobs, 40 projects and 200 skills of 160 letters are used. The reply names anything that could not be used, such as a job with no title or employer, and any job, project or skill the new wording leaves out.

Logos and skill bars are not drawn: the first is not in the profile, and a bar would state a level the person never gave. A photo is drawn only when it is asked for (see "Photo").

A turn uses at most 9 prints, 3 visual reviews, 18 model calls and 8 minutes of work. Progress is saved in MongoDB after each step, so a stopped function is carried on by the next request without a second version. A stopped run is also picked up by the scheduled sweep (`sweep.ts`, `/api/cron/sweep`), so it finishes with the tab shut.

If Chromium cannot start, the first version uses a basic layout and says so.

## Safety

A page plan can hold only known block types, numbers inside set ranges and plain colours, so a model cannot add a link, a script or a word. Versions made before page plans keep their stored styles, which pass through allowlists in `sanitise.ts`. They get a plan the first time their look changes. The browser has page scripts off, is offline, and gets a short list of environment variables with no secrets. Chromium's own sandbox cannot run inside a Vercel function, so the plan reader and the allowlists are the main protection there.

## Use in Auto Apply

The Brief's "Resume to send" copies the current PDF when an application is prepared and stores its SHA-256 with the approval. A page with side by side columns is sent as its one-column copy, and the Brief says so. Changing or deleting the document later does not change what is sent.

## Tests

`npm run test:documents` needs a MongoDB on this machine (`DOCUMENTS_TEST_MONGO_URI`) and Chromium. `tests/documents/live.ts` tries real models with an invented person and is run by hand. `PART=1/3` with its own `DOCUMENTS_TEST_DB` runs a third of a suite, so a slow suite can be shared between processes.

## Guards added after live rounds

These run in code, so they hold when a model slips or does not answer:

- A new letter with fewer than 50 words of body is written again, then replaced by the plain letter. It is never published as it is.
- Source notes such as "(e1)" are removed from the wording before it is checked.
- A line under a job must be told by that job's own text. A skill in the skills list is not proof that it was used there.
- Lines and skills that come back in another language are not printed twice or dropped.
- A coloured ring behind text, text as bright as the shape behind it, and wide coloured panels with nothing in them are caught.
- "Don't put my phone number" works without a model, including common misspellings.
