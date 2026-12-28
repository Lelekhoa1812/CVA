import { languagesOf } from "./facts";
import { readLenientJson } from "./lenient-json";
import { z } from "zod";
import { extractJsonCandidate, getModel } from "@/lib/ai";
import { checkDraftClaims } from "@/lib/generate/claim-check";
import { dataBlock } from "@/lib/prompt-data";
import { applyContentReply, contentReply, askedForAll, withEverything } from "./content";
import { COLOUR_NAMES, parseColour, readable, similar, tintOf, sameFamily, shadeLike } from "./colour";
import { FONTS, FONT_IDS, findFont } from "./font-catalog";
import { allBlocks } from "./grounding";
import { parseInstruction, reorder } from "./instruction";
import { blocksFor, headlineOf, PAGE_MM } from "./bind";
import { applyQuality, completeLayout, fillPhoto, settlePhoto, hasSideColumns, orderSections, places, readLayout, singleColumn, twoColumns, balanceColumns, findBlock } from "./layout";
import { headingLanguage, languageNamed } from "./heading-words";
import { layoutFromSeed, planPrompt, verifyStats, keepArrangement, keptAsks, moveSection, nameColours, keepNotes, WANTS_ART, WANTS_STATS } from "./planner";
import { APPROVED_LABELS, PARAM_RANGES, getSeed, seedDesign } from "./templates";
import { SECTION_IDS, type Brief, type ContactField, type ContentDoc, type Design, type DocumentKind, type FactSnapshot, type ReviewReport, type SectionId } from "./types";

// Motivation vs Logic:
// Motivation: an open-ended agent with tools is hard to bound and hard to test, and the models here have no dependable tool calling.
// Logic: four narrow questions, each with a strict answer that code checks: what is wanted, the wording, the look, and what is wrong with the
// page. Everything goes through one `complete` function, so tests can stand in for the models.

export type ModelRequest = { purpose: "brief" | "content" | "wording" | "proof" | "design" | "review" | "look"; prompt: string; images?: Buffer[]; /** The second of two drafts comes from another model. */ second?: boolean; /** Asked before without a usable answer, so another model goes first. */ again?: boolean; signal?: AbortSignal };
export type AgentDeps = {
  complete(request: ModelRequest): Promise<string>;
  checkClaims(args: { content: ContentDoc; facts: FactSnapshot; signal?: AbortSignal }): Promise<string | null>;
};

const TIMEOUT_MS = { brief: 40_000, wording: 40_000, proof: 45_000, content: 120_000, design: 120_000, review: 70_000, look: 60_000 } as const;

export const liveDeps: AgentDeps = {
  async complete({ purpose, prompt, images = [], second, again, signal }) {
    const timeoutMs = TIMEOUT_MS[purpose];
    const limit = AbortSignal.timeout(timeoutMs);
    const result = await getModel(purpose === "brief" || purpose === "wording" || purpose === "proof" ? "hard" : "document").generateContent({
      contents: [{ role: "user", parts: [{ text: prompt }, ...images.map((image) => ({ inlineData: { data: image.toString("base64"), mimeType: "image/png" } }))] }],
      signal: signal ? AbortSignal.any([signal, limit]) : limit, timeoutMs,
      // A design is long. Two slow models must still leave the third time to answer.
      ...(purpose === "design" ? { attemptShare: 0.42 } : {}),
      // The proof check was tried on planted sentences: Matilda missed none and took a third of the time, and the writer waits for it.
      ...(again ? { prefer: "freerouter" as const } : second || purpose === "proof" ? { prefer: "matilda" as const } : purpose === "review" || purpose === "look" ? { prefer: "freerouter" as const } : {}),
    });
    return result.response.text();
  },
  async checkClaims({ content, facts, signal }) {
    const draft = allBlocks(content).filter((block) => block.origin !== "verbatim").map((block) => block.text).join("\n");
    if (!draft) return null;
    const entry = (index: number, type: "experience" | "project", title: string, description: string) => ({ index, type, title, summary: "", description });
    const { reviewWarning } = await checkDraftClaims({
      draft, candidateName: facts.name, signal,
      evidence: [
        ...facts.experience.map((item, i) => entry(i, "experience", [item.role, item.company, item.dates].filter(Boolean).join(", "), item.source)), ...facts.projects.map((item, i) => entry(i, "project", item.name, item.source)),
        entry(90, "experience", "Profile summary, skills and education", [facts.summary, facts.skills.join(", "), facts.languages, ...facts.education.map((item) => [item.qualification, item.school, item.dates].join(" "))].join("\n")),
      ],
      clarificationContext: facts.stated.map((item) => item.text).join("\n"),
    });
    return reviewWarning ?? null;
  },
};

function readJson(text: string): unknown {
  const candidate = extractJsonCandidate(text);
  try { return readLenientJson(candidate); } catch { /* repaired below */ }
  // Common slips from mid-size models: a trailing comma, or a raw line break inside a string.
  return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1").replace(/"(?:[^"\\]|\\.)*"/g, (value) => value.replace(/\n/g, "\\n").replace(/\t/g, " ")));
}

/** Promises about the rest of the page, and page counts, which code keeps and reports by itself. */
const NOT_AN_ASK = /\b(?:everything|all|anything|nothing|rest|other)\b.*\b(?:else|rest|same|unchanged|untouched|as (?:it is|before))\b|\b(?:unchanged|untouched|stays? the same)\b|^(?:is |exactly |the (?:resume|cv|letter) is )?(?:one|two|three|four|\d)[- ]pages?(?: (?:total|long|only|in all|resume|cv))*$|\bpages? (?:both |all )?filled\b/i;

export type Job = { jobTitle: string; company: string; jobText: string };
const jobBlock = (job: Job) => [job.jobTitle && dataBlock("Job title", job.jobTitle, 200), job.company && dataBlock("Employer", job.company, 200), job.jobText && dataBlock("Job advertisement", job.jobText, 9_000)].filter(Boolean).join("\n");

// ---------------------------------------------------------------- what is wanted

const CONTACT_FIELDS = ["email", "phone", "linkedin", "website"] as const;
const contactFields = z.array(z.string()).catch([]).default([]).transform((list) => CONTACT_FIELDS.filter((field) => list.includes(field)));
const briefReply = z.object({
  intent: z.enum(["style", "content", "both", "question"]), maxPages: z.number().int().min(1).max(6).nullable().optional(), styleRequest: z.string().max(1_500).default(""), asks: z.array(z.string().max(240)).max(14).catch([]).default([]), contentRequest: z.string().max(1_500).default(""), wordingAsks: z.array(z.string().max(240)).max(14).catch([]).default([]), goBackTo: z.coerce.number().int().min(1).nullable().optional().catch(null),
  stated: z.array(z.string().max(1_500)).max(8).default([]), updateFromProfile: z.boolean().default(false), hideContacts: contactFields, showContacts: contactFields, columns: z.number().int().min(1).max(2).nullable().optional(), reply: z.string().max(900).default(""),
});

export async function readBrief(deps: AgentDeps, args: { message: string; kind: DocumentKind; creating: boolean; history: string[]; content: ContentDoc | null; facts: FactSnapshot; versions?: string[]; signal?: AbortSignal }): Promise<Brief> {
  const parsed = parseInstruction(args.message);
  if (parsed.simple && !args.creating) return parsed;
  const prompt = `You read one message from a person working on their ${args.kind === "letter" ? "cover letter" : "resume"} and say what they want. You do not do the work.

Return only JSON:
{"intent":"style|content|both|question","maxPages":null,"columns":null,"styleRequest":"","asks":[],"contentRequest":"","wordingAsks":[],"goBackTo":null,"stated":[],"updateFromProfile":false,"hideContacts":[],"showContacts":[],"reply":""}

- intent: "style" when only the look, layout, order of sections or number of pages changes. "content" when any wording, item or fact changes (shorten, rewrite, remove a job, tailor to a job, change tone). "both" when both. "question" when they only ask something and nothing should change.
- styleRequest: the look they want, in your own words, complete and concrete. Empty when none.
- asks: styleRequest split into the separate things a person could check by looking at the page, at most 14, each under 20 words. Keep every side, colour, number, shape and place they gave. "Navy sidebar on the left with my skills and contact details, white text" is ["navy sidebar on the left", "contact details and skills in the sidebar", "white text in the sidebar"]. When they say what goes in a part of the page, keep all of it, here and in styleRequest: "a title block in the corner with my name, my role and the sheet number 01" is ["title block in the corner", "my name, my role and sheet number 01 in the title block"]. Where something goes, or that it shows in one place only, is about the look, even when it is a name or a role. A named style ("like a magazine") is one item with what it should look like. Leave out page limits and wording. Only what this message asks for, never what earlier messages asked for. Empty when there is nothing about the look.
- contentRequest: the wording change they want, complete. Empty when none.
- wordingAsks: contentRequest split into the separate things a person could check by reading the finished text, at most 10, each under 20 words. "Say I have a PhD and make each job one line" is ["says they have a PhD", "each job is one line"]. Empty when there is nothing about the wording.
- Every wish about the words must be in contentRequest, including the exact title to print under the name. Write asks and wordingAsks as what is seen when it is done ("the name is larger"), not as orders.
- goBackTo: the number of an earlier version, only when the whole message asks for the page to be as it was then ("go back to how it was before you removed that job" is the version before the one that removed it). null when they want only part of it back, or anything kept or changed as well.
- stated: facts about themselves or exact replacement wording that they give in this message, copied word for word from the message. Never include instructions or style.
- updateFromProfile: true only when they ask to bring in changes from their saved profile.
- maxPages: a page limit they state in this message, otherwise null. columns: 1 or 2 only if they say so, otherwise null.
- hideContacts, showContacts: which of "email", "phone", "linkedin", "website" they ask to leave off, or to put back. "Don't remove my email" is not a request to hide it.
- reply: only for "question": a short, direct answer in plain Australian English. You cannot change names, employers, job titles, dates, schools or contact details here; those are edited in Your Profile and then brought in with "use my latest profile details". If they ask for such a change, use intent "question" and tell them that.

${args.creating ? "This is the first message, so the document is being created now. Use intent \"both\"." : ""}
${args.history.length ? dataBlock("Earlier messages from the person, oldest first", args.history.slice(-6).join("\n---\n"), 3_000) : ""}
${args.versions?.length ? dataBlock("Versions so far, each with the message that made it", args.versions.join("\n"), 3_000) : ""}
${dataBlock("Jobs and projects in the profile", [...args.facts.experience.map((item) => `${item.role}, ${item.company}`), ...args.facts.projects.map((item) => item.name)].join("\n"), 2_000)}
${dataBlock("Message", args.message, 4_000)}`;
  try {
    const reply = briefReply.parse(readJson(await deps.complete({ purpose: "brief", prompt, signal: args.signal })));
    if (!args.creating && reply.goBackTo && reply.goBackTo <= (args.versions?.length ?? 0)) return { ...parsed, intent: "undo", goBackTo: reply.goBackTo, simple: true };
    const settled = [...(parsed.wants.hideContacts ?? []), ...(parsed.wants.showContacts ?? [])];
    const contacts = (own: ContactField[] | undefined, read: ContactField[]) => { const list = [...(own ?? []), ...read.filter((field) => !settled.includes(field))]; return list.length ? list : undefined; };
    const intent = args.creating ? "both" : parsed.refreshProfile || reply.updateFromProfile ? "both" : reply.intent === "question" && !reply.reply ? "style" : reply.intent;
    return {
      ...parsed, intent, simple: false, refreshProfile: parsed.refreshProfile || reply.updateFromProfile, stated: reply.stated, reply: reply.reply,
      maxPages: parsed.maxPages !== undefined ? parsed.maxPages : reply.maxPages ?? undefined,
      wants: { ...parsed.wants, ...(parsed.wants.columns || !reply.columns ? {} : { columns: reply.columns as 1 | 2 }), hideContacts: contacts(parsed.wants.hideContacts, reply.hideContacts), showContacts: contacts(parsed.wants.showContacts, reply.showContacts) },
      styleRequest: reply.styleRequest || (intent === "content" ? "" : args.message), asks: reply.asks.map((item) => item.trim()).filter((item) => item && !NOT_AN_ASK.test(item)).slice(0, 14), wordingAsks: onlyWording(reply.wordingAsks, reply.asks).filter((item) => fromMessage(item, args.message)), contentRequest: reply.contentRequest || (intent === "style" ? "" : args.message),
    };
  } catch (error) {
    args.signal?.throwIfAborted();
    if (args.creating) return { ...parsed, intent: "both", simple: false, contentRequest: args.message };
    // Without a model, a message that asks for a rewrite cannot be split up. Treat it as both, so neither half is ignored.
    const wording = /\b(shorten|rewrite|reword|tailor|remove|add|mention|emphasi[sz]e|focus|tone|wording|bullet|paragraph|sentence|summary|expand|cut|delete|replace)\b/i.test(args.message);
    void error;
    return { ...parsed, intent: wording ? "both" : "style", simple: false, contentRequest: wording ? args.message : "" };
  }
}

// ---------------------------------------------------------------- wording

function factsForPrompt(facts: FactSnapshot): string {
  // With many jobs each gives up some detail, so the last ones are never cut off the end of the prompt.
  const room = Math.floor(28_000 / Math.max(1, facts.experience.length + facts.projects.length));
  return JSON.stringify({
    summary: facts.summary, skills: facts.skills, languages: facts.languages,
    experience: facts.experience.map((item) => ({ id: item.id, role: item.role, company: item.company, location: item.location, dates: item.dates, details: item.source.slice(0, Math.min(2_500, room)) })),
    projects: facts.projects.map((item) => ({ id: item.id, name: item.name, details: item.source.slice(0, Math.min(1_500, room)) })), education: facts.education, statedByThePerson: facts.stated,
  });
}

function contentForPrompt(content: ContentDoc): string {
  const bullets = (list: ContentDoc["experience"]) => list.map((item) => ({ id: item.factId, bullets: item.bullets.map((block) => block.text) }));
  return JSON.stringify(content.kind === "letter"
    ? { letter: content.letter && { greeting: content.letter.greeting, paragraphs: content.letter.paragraphs.map((item) => item.text), closing: content.letter.closing } }
    : { summary: content.summary?.text ?? null, experience: bullets(content.experience), projects: bullets(content.projects), education: content.education, skills: content.skills, showLanguages: content.showLanguages, languages: content.languages });
}

const WRITING = `Writing rules:
- Plain Australian English. Specific and calm. No clichés ("passionate", "proven track record", "dynamic", "leverage", "spearheaded"), no exaggeration, no em dashes.
- Every statement must be supported by the facts below. Never add a figure, tool, employer, qualification, result or responsibility that is not there. Do not combine two facts into a new claim. A number may only be repeated exactly.
- Never promote the person: write "led", "managed" or "oversaw" only where the facts say so, about the same thing and the same size (one 60 bed home is not "60-bed facilities").
- Keep the tense of each fact, line by line. Work the facts tell in the past ("Rebuilt the service") stays in the past, also in a job the person still has. Work they tell in the present ("Lead the rota") stays in the present.
- A line under a job tells only that job. Never put a project under a job.
- A project is described only under its own name.
- The advertisement says what the employer wants, never what the person has done. Do not say or imply that the person has done something only the advertisement mentions. Leave the gap out, or say what they have done that is closest.
- State what was done and its recorded result. Do not add a purpose or benefit ("to improve reliability", "ensuring quality") that the facts do not state.
- "languages" lists the languages to print. To take one out, list the others.
- "sources" lists the ids of the facts each piece of text uses (e1, p2, m1, summary, skills).
- The page prints names, employers, job titles, dates, schools and contact details by itself. Do not return them as fields.`;

const LOOK = /\b(?:columns?|chart|donut|map|pins?|timeline|bold|italics?|infographic|side ?bar|fonts?|colou?rs?|icons?|centred|centered|aligned|e-?mail|phone|linkedin|contact details)\b/i;
/** The finished text cannot show how something looks, and a wish that is checked on the page is not checked twice. */
export function onlyWording(wording: string[], asks: string[]): string[] {
  const words = (value: string) => (value.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((word) => word.slice(0, 5));
  const looked = asks.map((ask) => new Set(words(ask)));
  return wording.map((item) => item.trim()).filter((item) => { const own = words(item); return item && !LOOK.test(item) && !(own.length && looked.some((ask) => own.filter((word) => ask.has(word)).length >= own.length * 0.6)); }).slice(0, 10);
}

/** A wish that shares no word with the message was made up. */
const fromMessage = (wish: string, message: string) => { const stems = (value: string) => (value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).map((word) => word.slice(0, 4)); const own = new Set(stems(message)); return stems(wish).some((word) => own.has(word)); };

const LENGTH = /\b(?:short\w*|long\w*|brief\w*|concise|trim|expand|add|more|less|fewer|rewrite|reword|rephrase|mention|include|say|focus|tailor|remove|cut|drop|delete|paragraphs?|words?|sentences?|tone|about|start (?:again|over)|half|detail\w*|improve|formal|friendl\w*)\b/i;

const wordingReply = z.object({ answers: z.array(z.object({ n: z.coerce.number(), done: z.enum(["yes", "partly", "no"]), why: z.string().catch("").default("") })) });
export type WordingGap = { ask: string; why: string; part: boolean };
/** Reads the finished text against each thing asked of the wording, so nothing asked for is passed over in silence. */
export async function checkWording(deps: AgentDeps, args: { asks: string[]; content: ContentDoc; facts: FactSnapshot; signal?: AbortSignal }): Promise<WordingGap[]> {
  const prompt = `A person asked for changes to the wording of their ${args.content.kind === "letter" ? "cover letter" : "resume"}. Read the finished text and say, for each thing they asked, whether it was done.

Asked for:
${args.asks.map((item, i) => `${i + 1}. ${item}`).join("\n")}

${dataBlock("The finished text", contentForPrompt(args.content), 24_000)}
${dataBlock("Printed exactly as in the profile, and never reworded or translated", JSON.stringify({ name: args.facts.name, titleUnderTheName: args.content.headline ?? args.facts.experience[0]?.role ?? "", jobs: args.facts.experience.filter((item) => args.content.experience.some(({ factId }) => factId === item.id)).map((item) => ({ id: item.id, title: item.role, employer: item.company, dates: item.dates })), projects: args.facts.projects.filter((item) => args.content.projects.some(({ factId }) => factId === item.id)).map((item) => ({ id: item.id, name: item.name })), education: args.facts.education.filter((item) => args.content.education.includes(item.id)), languages: args.content.showLanguages ? languagesOf(args.content, args.facts) : "", headingsOnThePage: args.content.kind === "resume" ? ["Profile", "Experience", "Projects", "Education", "Skills", "Languages"] : [] }), 9_000)}

Rules: answer every number once. A job, project or section that is in neither block is not on the page. "yes" when the text does it. "no" when it does not, also when it was left out because the profile does not support it. "partly" when some of it is missing. Judge only the wording, not colours, fonts or places. If something was about the look, answer "yes". Do not guess: when you cannot tell, answer "partly" and say what to look at.
"why": for "partly" and "no", at most 18 words of plain English to the person ("your"), saying what is missing. When they asked to state something about themselves that the profile does not give, write "your profile does not say so, so it was left out".
Return only JSON: {"answers":[{"n":1,"done":"yes|partly|no","why":""}]}`;
  const reply = wordingReply.parse(readJson(await deps.complete({ purpose: "wording", prompt, signal: args.signal })));
  // "Your profile does not say so" is untrue when the name they asked for is in it. The line was lost in the checks.
  const profile = JSON.stringify(factsForPrompt(args.facts)).toLowerCase();
  const honest = (ask: string, why: string) => { const names = ask.match(/(?<=\s)\p{Lu}[\p{L}\p{N}'&-]+(?: \p{Lu}[\p{L}\p{N}'&-]+)*/gu) ?? []; return /profile does not/i.test(why) && names.length && names.every((name) => profile.includes(name.toLowerCase())) ? "it is in your profile, so ask me again to add it" : why; };
  // A wish the check passed over is not one that was met.
  const silent = args.asks.filter((_, i) => !reply.answers.some((item) => item.n === i + 1)).map((ask): WordingGap => ({ ask, why: "I could not confirm this, so please look at it yourself", part: true }));
  return [...reply.answers.flatMap(({ n, done, why }) => (done !== "yes" && args.asks[n - 1] ? [{ ask: args.asks[n - 1], why: honest(args.asks[n - 1], why).replace(/\s+/g, " ").trim().replace(/[.]$/, "").slice(0, 160), part: done === "partly" }] : [])), ...silent];
}

export async function writeContent(deps: AgentDeps, args: { base: ContentDoc; facts: FactSnapshot; job: Job; request: string; creating: boolean; maxPages: number | null; problems: string[]; second?: boolean; signal?: AbortSignal }): Promise<{ content: ContentDoc; note: string }> {
  const letter = args.base.kind === "letter";
  const shape = letter
    ? `{"letter":{"greeting":"Dear hiring team,","paragraphs":[{"text":"","sources":["e1"]}],"closing":"Kind regards,"},"note":""}`
    : `{"headline":"","summary":{"text":"","sources":["e1"]},"experience":[{"id":"e1","bullets":[{"text":"","sources":["e1"]}]}],"projects":[{"id":"p1","bullets":[{"text":"","sources":["p1"]}]}],"education":["d1"],"skills":[{"label":"","items":[""]}],"showLanguages":true,"languages":["English"],"note":""}`;
  // Public employers score each criterion by itself, so an answer that is spread over the letter loses marks.
  const criteria = letter && /\bcriteri(?:a|on)\b/i.test(args.request)
    ? `- They want the selection criteria answered. This replaces the middle and the length above: after a short opening, write one paragraph for each criterion in the advertisement, in its order, 300 to 420 words in all. Start each with a few words that name its subject and a colon ("Emergency and surgical nursing: "), then go straight to the example from the facts that answers it best, told properly. Never copy out the criterion itself: the panel wrote it. Use a different example each time where the facts allow. When the facts hold no example, say in one sentence what is missing and the closest thing they have done. Leave the "desirable" list out unless the facts answer it.
`
    : "";
  const guide = letter
    ? `A cover letter body of three or four paragraphs, 200 to 280 words unless they ask for another length, first person. It should read as if a thoughtful person wrote it to one reader.
- Opening: the role and the employer, then straight to the one piece of work that matters most for this job, with its result.
- Middle: two or three more pieces of work, picked because they answer the advertisement. Tell each one properly: what the task was, what the person did, what came of it, with the facts' own details. Link them the way a person would ("Before that, at ..."), and let the reader draw the conclusion.
- Never recite the advertisement ("Your role requires ...", "Excellent communication is essential", "as required") and never argue the fit ("This aligns with", "These experiences demonstrate my ability to", "skills directly applicable to", "positions me to", "I am confident"), and never say what a job taught you or which skill it shows.
- Where the advertisement asks for something the facts do not have, say nothing about having it. If the person asks for honesty, or not to overstate, name the most important gap in one plain sentence and then the closest thing they have really done.
- Closing: one or two sentences on which part of this employer's work, as the advertisement describes it, they would like to do, and an offer to talk.
- Do not tell the same fact twice, and do not start more than two sentences in a row with "I". Vary the openings, but never hide the person ("Two staff were trained"): they did it, so say so.
${criteria}When they name the reader, greet that person and do not explain in the letter who the reader is.
If there is no advertisement, write for the person's own field. Describe the employer only with what the advertisement says. Do not put the date, address, greeting or sign-off inside paragraphs. When they ask for another language, write the greeting and the sign-off in it too.`
    : `A resume. Headline: the short title under the name, at most 6 words. Use the latest job title when it fits the work they want. When it does not (a graduate with a cafe job), use their qualification or field in the facts' own words, such as "Environmental science graduate". Summary: two or three sentences, at most 55 words. Each bullet: one sentence, 10 to 28 words, starts with what the person did, keeps the concrete result. Up to 5 bullets for the most recent job, fewer for older ones. Keep every job unless the person asks otherwise. Keep projects that help. Group skills under one to four short labels when there are more than twelve, each true of every skill in it; use only skills from the facts, spelled the same way.${args.maxPages === 1 ? " It must fit one page, so be selective: at most 4 bullets for the most recent job and 2 for older ones." : " Aim for one to two pages."}`;
  const prompt = `You write the wording of a ${letter ? "cover letter" : "resume"}. Another system handles the design.

${guide}

${WRITING}

Return only JSON in this shape:
${shape}
${args.creating ? "" : "The document already exists. Change only what the request asks for. Return only the top level fields that change, each of them complete, and leave the other fields out: they stay exactly as they are. When you return experience or projects, include every entry that should stay, with its wording unchanged."}
"note": one short sentence for the person about what you changed.

${dataBlock("Facts about the person", factsForPrompt(args.facts), 40_000)}
${jobBlock(args.job)}
${args.creating ? "" : dataBlock("Current wording", contentForPrompt(args.base), 24_000)}
What the person asked for (follow it within the rules above): ${JSON.stringify((args.request || (letter ? "Write the letter." : "Write the resume.")).slice(0, 4_000))}
${args.problems.length ? `Your last answer broke the rules. Fix each point and return the full JSON again:\n- ${args.problems.slice(0, 8).join("\n- ")}` : ""}`;
  const reply = contentReply.parse(readJson(await deps.complete({ purpose: "content", prompt, second: args.second, signal: args.signal })));
  // The example names one language. A model that copies it would drop the others.
  if (!/\b(?:languages?|bilingual|speak|fluent)\b/i.test(args.request) && !args.facts.languages.toLowerCase().split(/[^\p{L}]+/u).some((word) => word.length > 3 && args.request.toLowerCase().includes(word))) { delete reply.languages; delete reply.showLanguages; }
  // A short list needs no group names, and a name that does not fit every skill in it is a small untruth.
  if (args.creating && reply.skills && reply.skills.reduce((sum, group) => sum + group.items.length, 0) <= 12 && !/\b(?:group|categor|sort|organi[sz])/i.test(args.request)) reply.skills = [{ label: "", items: reply.skills.flatMap((group) => group.items) }];
  if (letter && !reply.letter) throw new Error("No letter was returned");
  // A new greeting must not cost the paragraphs, or bring back what an earlier message cut.
  if (letter && !args.creating && args.base.letter && !LENGTH.test(args.request)) {
    const count = (list: Array<{ text: string }>) => list.reduce((sum, item) => sum + item.text.split(/\s+/).length, 0);
    const change = count(reply.letter!.paragraphs) / Math.max(1, count(args.base.letter.paragraphs));
    if (change < 0.6 || change > 1.5) reply.letter!.paragraphs = args.base.letter.paragraphs.map((item) => ({ text: item.text, sources: item.sourceIds }));
  }
  // The title under the name changes only when the request is about it or about the job.
  if (!args.creating && !/title|headline|strapline|tagline|under my name|role|position|job|appl(?:y|ying|ication)|tailor|target|rewrite|reword|improve/i.test(args.request)) delete reply.headline;
  const written = applyContentReply(args.base, args.facts, reply);
  const whole = letter ? [] : askedForAll(args.request);
  return { content: whole.length ? withEverything(written, args.facts, whole) : written, note: reply.note ?? "" };
}

// ---------------------------------------------------------------- the look

const num = (range: readonly [number, number]) => z.coerce.number().transform((value) => Math.max(range[0], Math.min(range[1], value))).optional().catch(undefined);
const text = z.string().optional().catch(undefined);
const styleReply = z.object({ accent: text, second: text, ink: text, muted: text, tint: text, bodyFont: text, headingFont: text, size: num(PARAM_RANGES.size), lineHeight: num(PARAM_RANGES.lineHeight), gap: num(PARAM_RANGES.gap) });
/** Cut at the end of a clause or a word, never inside one. */
export function shortened(text: string, most: number) {
  if (text.length <= most) return text;
  const head = text.slice(0, most + 1);
  const clause = Math.max(head.lastIndexOf("; "), head.lastIndexOf(". "), head.lastIndexOf(", "));
  return head.slice(0, clause > most / 2 ? clause : head.lastIndexOf(" ")).replace(/[\s,;.]+(?:and|with|for|the|a|an|of)?$/i, "");
}

const planReply = z.object({ idea: z.string().catch("").default(""), style: styleReply.catch({}).default({}), labels: z.record(z.string(), z.unknown()).optional().catch(undefined), cannot: z.array(z.string()).catch([]).default([]) }).loose();

export type Plan = { design: Design; /** What was asked for and cannot be shown, in the model's words. */ cannot: string[]; /** Parts of the plan that were not used, and why. */ dropped: string[] };

/** A ready-made design as a plan, for when no model answers and for a design asked for by name. */
export function startingDesign(kind: DocumentKind, id: string, page: Design["page"] = "A4"): Design {
  const design = seedDesign(id, page);
  return { ...design, layout: layoutFromSeed(design, kind) };
}

/** Older versions have no plan. They get one the first time their look changes. */
export const withLayout = (design: Design, kind: DocumentKind): Design => (design.layout ? design : { ...design, css: "", html: "", layout: layoutFromSeed(design, kind) });

type PlanArgs = { current: Design | null; kind: DocumentKind; brief: Brief; job: Job; facts: FactSnapshot; content: ContentDoc; feedback: string[]; companion?: Design | null; second?: boolean; /** They have uploaded a photo. */ photo?: boolean; signal?: AbortSignal };

const PHOTO = /\b(?:photos?|head ?shot|portrait|pictures? of (?:me|myself)|my (?:picture|face))\b/i;
const NO_PHOTO = /\b(?:no|without|remove|drop|delete|hide|lose|not|take (?:out|off|away))\b[^.;,\n]{0,24}\b(?:photos?|head ?shot|portrait|picture)\b/i;
const photoWish = (asked: string, had: boolean) => (NO_PHOTO.test(asked) ? "none" : PHOTO.test(asked) ? "show" : had ? "keep" : "none");

/** Asks for one plan of the whole page. The model decides the arrangement; it never sees or writes a line of the page's own code. */
export async function designPage(deps: AgentDeps, args: PlanArgs): Promise<Plan> {
  const { kind, brief, facts, content } = args;
  const start = args.current ? withLayout(args.current, kind) : null;
  const moved = start?.layout && !args.feedback.length ? moveSection(start.layout, [brief.styleRequest, ...(brief.asks ?? [])], brief.exact) : null;
  if (moved) {
    const design = applyWants({ ...start!, css: "", html: "", layout: completeLayout(moved, kind, blocksFor(content, facts)) }, brief.wants, kind);
    design.asks = [...keptAsks(start!.asks ?? [], brief.asks ?? []), ...(brief.asks ?? [])].slice(-14);
    return { design, cannot: [], dropped: [] };
  }
  const prompt = planPrompt({
    kind, request: brief.styleRequest, asks: brief.asks ?? [], kept: keptAsks(start?.asks ?? [], brief.asks ?? []).slice(-10), current: start, content, facts, jobTitle: args.job.jobTitle, maxPages: brief.maxPages ?? null, feedback: args.feedback, companion: args.companion ?? null, second: args.second, photo: args.photo,
  });
  const reply = planReply.parse(readJson(await deps.complete({ purpose: "design", prompt, second: args.second, signal: args.signal })));
  const read = readLayout(reply);
  // A small change may come back as colours and fonts alone. The arrangement then stays as it is.
  const plan = read.layout ?? (Object.values(reply.style).some((value) => value !== undefined) ? start?.layout ?? null : null);
  if (!plan) throw new Error("No page plan was returned");
  const base = start ?? startingDesign(kind, "ledger");
  const asked = [brief.styleRequest, ...(brief.asks ?? [])].join(". ");
  const wished = [asked, brief.exact ?? "", ...(start?.asks ?? [])].join(". ");
  keepNotes(plan, [brief.exact ?? brief.styleRequest, facts.name, headlineOf(content, facts), ...(start?.layout ? places(start.layout).map(({ block }) => block.text ?? "") : [])].join(" "));
  if (!WANTS_ART.test(wished)) plan.shapes = start?.layout?.shapes ?? args.companion?.layout?.shapes ?? [];
  if (!WANTS_STATS.test(wished) && !(start?.layout && findBlock(start.layout, "stats"))) for (const { block } of places(plan)) if (block.type === "stats") block.items = [];
  if (/\benglish only\b|\bonly english\b|\b(?:take out|remove|drop|without|no) (?:the |any )?(?:\w+ )?translations?\b/i.test(asked)) { delete plan.headings.also; delete plan.headings.language; }
  else {
    // "English headings with Polish in brackets" keeps the English. The brackets go around the translation, which is how it is printed.
    const wish = asked.split(/[.;,\n]/).find((part) => /\b(?:heading|section|title)/i.test(part) && languageNamed(part) && /\b(?:translat\w*|bilingual|both|english|as well|too|brackets?|under|beside|next to)\b/i.test(part));
    if (wish) { plan.headings.also = headingLanguage(languageNamed(wish)); delete plan.headings.language; delete plan.headings.before; delete plan.headings.after; }
  }
  const layout = completeLayout(start?.layout ? keepArrangement(start.layout, plan, asked) : plan, kind, blocksFor(content, facts));
  // Page numbers are for people who ask, and for pages after the first.
  if (!/footer|page number|page x|number(?:ed|s) .*page/i.test([brief.styleRequest, ...(brief.asks ?? []), ...(start?.asks ?? [])].join(" ")) && !start?.layout?.footer.show.includes("page")) layout.footer.show = "none";
  layout.second = parseColour(reply.style.second) ?? layout.second ?? base.layout?.second;
  const dropped = [...read.dropped, ...verifyStats(layout, facts).map((item) => `"${item}" is not in one line of the person's own facts, so it was left out of the key numbers`)];
  // Key numbers that did not hold up leave an empty block behind.
  const finished = completeLayout(settlePhoto(PHOTO.test(asked) && !NO_PHOTO.test(asked) ? fillPhoto(layout, args.photo ? "photo" : "monogram") : layout, photoWish(asked, Boolean(start?.layout && findBlock(start.layout, "photo")) || Boolean(args.companion?.layout && findBlock(args.companion.layout, "photo"))), Boolean(args.photo)), kind, blocksFor(content, facts));
  const even = start || args.companion ? finished : balanceColumns(finished, content, wished, PAGE_MM[brief.wants.page ?? base.page][0] - finished.margins.left - finished.margins.right);
  const styled = mergeStyle(base, reply, brief);
  const design = applyWants({ ...(start && !args.feedback.length ? keepUnnamed(start, { ...styled, layout: even }, asked) : { ...styled, layout: even }), css: "", html: "" }, brief.wants, kind);
  design.asks = [...keptAsks(start?.asks ?? [], brief.asks ?? []), ...(brief.asks ?? [])].slice(-14);
  // The old colour goes too, unless the request says that some of it stays.
  const accent = design.params.accent;
  design.layout = nameColours(design.layout!, accent !== base.params.accent && /\b(?:keep|leave|stays?|remain|except|only|but)\b/i.test(asked) ? [accent] : [accent, base.params.accent]);
  design.idea = shortened(reply.idea.replace(/\s+/g, " ").trim(), 220);
  return { design, cannot: reply.cannot.map((item) => item.replace(/\s+/g, " ").trim()).filter((item) => item && related(item, asked) && !/anything asked for|this format cannot show|\b(?:US letter|letter[- ](?:size|paper)|paper size|page size|A4)\b/i.test(item)).slice(0, 3), dropped };
}

const stems = (value: string) => new Set((value.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((word) => word.slice(0, 6)));
/** Models apologise for things nobody asked for. */
const related = (item: string, asked: string) => {
  // Photos and translated headings are handled by code, which reports on them itself.
  if (/\btranslat|\bphotos?\b|\bheadshot/i.test(item)) return false;
  const known = stems(asked); return [...stems(item)].some((word) => known.has(word) && !["cannot", "format", "layout", "design", "page", "resume", "letter"].includes(word)); };

const NEW_LOOK = /\b(?:redesign|restyle|looks?|styles?|theme|like an?|magazine|newspaper|poster|receipt|modern|elegant|bold(?:er)?|fun|playful|professional|clean(?:er)?|minimal\w*|different|fresh|start (?:again|over)|dark(?:er)?|light(?:er)?|feel|formal|creative|plain(?:er)?|simpler?|quieter|calmer)\b/i;
const COLOURFUL = new RegExp(`\\b(?:colou?r\\w*|palette|tints?|shades?|gradient|bands?|panels?|side ?bar|highlight\\w*|contrast|background|ink|${COLOUR_NAMES.join("|")})\\b|#[0-9a-f]{3}`, "i");
/** What a small change does not mention stays: a model asked to move one section sometimes repaints the page or shrinks the name. */
export function keepUnnamed(before: Design, after: Design, asked: string): Design {
  if (NEW_LOOK.test(asked) || !before.layout || !after.layout) return after;
  const next = structuredClone(after);
  if (!COLOURFUL.test(asked)) {
    for (const key of ["accent", "ink", "muted", "tint"] as const) next.params[key] = before.params[key];
    next.layout!.background = before.layout.background;
    next.layout!.second = before.layout.second;
  }
  if (!/\b(?:fonts?|type\w*|serif|sans|letters?|lettering|mono\w*|script|handwrit\w*)\b/i.test(asked)) { next.params.bodyFont = before.params.bodyFont; next.params.headingFont = before.params.headingFont; }
  if (!/\b(?:name|title|head\w*|big\w*|small\w*|larg\w*|size|banner|band)\b/i.test(asked)) {
    const [from, to] = [before, next].map((design) => places(design.layout!).find(({ block }) => block.type === "name")?.block);
    if (from && to) { if (from.size) to.size = from.size; else delete to.size; }
  }
  if (!/\b(?:sections?|headings?|rename|call(?:ed)?|titles?|labels?|names?)\b/i.test(asked)) next.labels = before.labels;
  if (before.layout?.quality && next.layout && !/\b(?:ats|harvard|quality|margin|redesign|restyle|look|style)\b/i.test(asked)) next.layout.quality = before.layout.quality;
  return next;
}

function sections(list: string[] | undefined): SectionId[] | null {
  const ids = [...new Set((list ?? []).map((item) => item.toLowerCase().trim()))].filter((item): item is SectionId => (SECTION_IDS as readonly string[]).includes(item));
  return ids.length ? ids : null;
}

export function mergeStyle(current: Design, reply: { style: z.infer<typeof styleReply>; labels?: Record<string, unknown> }, brief: Pick<Brief, "styleRequest" | "exact">): Design {
  const base = structuredClone(current);
  const { style } = reply;
  const colour = (value: string | undefined, fallback: string) => parseColour(value) ?? fallback;
  const font = (value: string | undefined, fallback: string, body: boolean) => { const id = value ? findFont(value)?.id : undefined; return id && !(body && FONTS[id].displayOnly) ? id : fallback; };
  const p = base.params;
  const accent = colour(style.accent, p.accent);
  const tint = parseColour(style.tint);
  base.params = {
    ...p, accent, ink: colour(style.ink, p.ink), muted: colour(style.muted, p.muted),
    // A wash too dark to read on would fail the contrast check, so it is made from the accent instead.
    tint: tint && readable("#333333", tint) === "#333333" ? tint : accent === p.accent ? p.tint : tintOf(accent),
    bodyFont: font(style.bodyFont, p.bodyFont, true), headingFont: font(style.headingFont, p.headingFont, false), size: style.size ?? p.size, lineHeight: style.lineHeight ?? p.lineHeight, gap: style.gap ?? p.gap,
  };
  for (const [id, label] of Object.entries(reply.labels ?? {})) {
    const section = sections([id])?.[0];
    const clean = typeof label === "string" ? label.replace(/\s+/g, " ").replace(/^[\s[({<]+|[\s\])}>]+$/g, "").trim() : "";
    if (!section || !clean || clean.length > 40) continue;
    // A section name could carry a claim ("Award-winning work"), so it must be a known one or the person's own words.
    if (APPROVED_LABELS[section].some((item) => item.toLowerCase() === clean.toLowerCase()) || (brief.exact ?? brief.styleRequest).toLowerCase().includes(clean.toLowerCase())) base.labels[section] = clean;
  }
  return base;
}

/** A quiet dark colour for when the person refuses the one in use. */
const plainAccent = (refused: string[]) => ["#33383f", "#1c3d6e", "#1e4d36"].find((colour) => !refused.some((item) => similar(item, colour))) ?? "#111111";
function otherFont(id: string, refused: string[] | undefined): string {
  if (!refused?.includes(id)) return id;
  const { generic } = FONTS[id as keyof typeof FONTS];
  const free = FONT_IDS.filter((item) => !refused.includes(item) && !FONTS[item].displayOnly);
  return free.find((item) => FONTS[item].generic === generic) ?? free[0] ?? id;
}

/** The exact requirements, applied by code whatever the model answered. */
export function applyWants(input: Design, wants: Brief["wants"], kind: DocumentKind = "resume"): Design {
  let design = structuredClone(input);
  if (wants.seed && wants.seed !== design.seed) design = { ...(design.layout ? startingDesign(kind, wants.seed, design.page) : seedDesign(wants.seed, design.page)), labels: design.labels, order: design.order };
  if (wants.columns && wants.columns !== design.columns) {
    design.columns = wants.columns;
    if (wants.columns === 2 && !design.sidebar.length) design.sidebar = ["skills", "education", "languages"];
  }
  if (wants.columns === 1 && !design.layout && getSeed(design.seed).columns === 2) design = { ...design, seed: "harbour", css: "" };
  if (wants.page) design.page = wants.page;
  if (wants.not?.accents?.some((colour) => similar(design.params.accent, colour)) && !wants.accent) { design.params.accent = plainAccent(wants.not.accents); design.params.tint = tintOf(design.params.accent); }
  if (wants.swap) {
    const { from, to } = wants.swap;
    const p = design.params;
    const old = p.accent;
    const reach = (value: string | undefined): value is string => Boolean(value?.startsWith("#") && sameFamily(value, from));
    const second = design.layout?.second;
    const any = [p.accent, p.ink, second, design.layout?.background].some(reach);
    if (reach(p.accent) || !any) { p.accent = to; p.tint = tintOf(to); }
    if (reach(p.ink)) p.ink = shadeLike(p.ink, to);
    if (design.layout) design.layout = JSON.parse(JSON.stringify(nameColours(design.layout, [old])).replace(/"(#[0-9a-f]{6})"/gi, (whole, hex: string) => (reach(hex) ? `"${shadeLike(hex, to)}"` : whole)));
  }
  if (wants.accent && design.layout && !similar(design.params.accent, wants.accent)) design.layout = nameColours(design.layout, [design.params.accent]);
  if (wants.accent) { if (!similar(design.params.accent, wants.accent) || !similar(readable(design.params.accent), readable(wants.accent))) design.params.accent = wants.accent; design.params.tint = tintOf(design.params.accent); }
  if (wants.bodyFont && !(FONTS as Record<string, { displayOnly?: boolean }>)[wants.bodyFont]?.displayOnly) design.params.bodyFont = wants.bodyFont;
  if (wants.headingFont) design.params.headingFont = wants.headingFont;
  if (!wants.bodyFont) design.params.bodyFont = otherFont(design.params.bodyFont, wants.not?.bodyFonts);
  if (!wants.headingFont) design.params.headingFont = otherFont(design.params.headingFont, wants.not?.headingFonts);
  if (wants.minSize) { design.params.minSize = wants.minSize; design.params.size = Math.max(design.params.size, wants.minSize); }
  if (wants.size) design.params.size = Math.max(PARAM_RANGES.size[0], Math.min(PARAM_RANGES.size[1], wants.size));
  if (design.layout) {
    const printed = places(design.layout).map(({ block }) => block.type).filter((type): type is SectionId => (SECTION_IDS as readonly string[]).includes(type));
    const order = [...printed, ...design.order.filter((id) => !printed.includes(id))];
    design.order = reorder(order, wants);
    if (wants.columns === 1 && hasSideColumns(design.layout)) design.layout = singleColumn(design.layout, kind, design.order);
    else if (wants.columns === 2 && kind === "resume" && !hasSideColumns(design.layout)) design.layout = twoColumns(design.layout, design.order);
    else if (design.order.join() !== order.join()) design.layout = orderSections(design.layout, design.order);
    const inherited = design.layout.quality?.profile === "ats-plain" || design.layout.quality?.profile === "harvard-formal" ? design.layout.quality.profile : undefined;
    const quality = wants.columns === 2 ? undefined : wants.quality ?? inherited;
    if (wants.columns === 2 && inherited) delete design.layout.quality;
    if (quality) {
      design.layout = applyQuality(design.layout, quality, kind, design.order);
      if (quality === "ats-plain") design.columns = 1;
      design.params.size = Math.max(design.params.size, design.layout.quality?.minBodyPt ?? 9.5);
    }
    // The order reported is the order printed, whatever was asked for.
    const now = places(design.layout).map(({ block }) => block.type).filter((type): type is SectionId => (SECTION_IDS as readonly string[]).includes(type));
    design.order = [...now, ...design.order.filter((id) => !now.includes(id))];
    if (wants.colourHeadings) design.layout.headings.colour = "accent";
    design.columns = hasSideColumns(design.layout) ? 2 : 1;
    return design;
  }
  design.order = reorder(design.order, wants);
  const tail = ".label{color:var(--accent-text)}";
  if (wants.colourHeadings && !design.css.endsWith(tail)) design.css = `${design.css}${design.css ? "\n" : ""}${tail}`;
  return design;
}

/** Kinds of letters, not names of fonts. */
const GENERAL_WORDS = new Set(["mono", "monospace", "script", "handwriting", "handwritten", "bauhaus", "impact", "plex"]);
/** What code could not give exactly as asked, in plain words. */
export function wantNotes(message: string, wants: Brief["wants"]): string[] {
  const notes: string[] = [];
  const lower = message.toLowerCase();
  for (const id of new Set([wants.bodyFont, wants.headingFont])) {
    const font = id && id in FONTS ? FONTS[id as keyof typeof FONTS] : null;
    const asked = font && !lower.includes(font.family.toLowerCase()) ? font.aliases.filter((name) => lower.includes(name) && !GENERAL_WORDS.has(name)).sort((a, b) => b.length - a.length)[0] : null;
    if (font && asked) notes.push(`${asked.replace(/\b[a-z]/g, (char) => char.toUpperCase())} cannot be placed inside the PDF, so I used ${font.family}, ${["gelasio", "tinos", "arimo", "carlito"].includes(id!) ? "which has the same letter widths" : "a close match"}.`);
  }
  if (wants.size && wants.size < PARAM_RANGES.size[0]) notes.push(`The smallest body text I use is ${PARAM_RANGES.size[0]} pt, so it stays readable when printed.`);
  if (wants.size && wants.size > PARAM_RANGES.size[1]) notes.push(`The largest body text I use is ${PARAM_RANGES.size[1]} pt.`);
  if (wants.accent && !similar(wants.accent, readable(wants.accent))) notes.push("That colour is too light to read as text, so headings use a darker shade of it.");
  return notes;
}

// ---------------------------------------------------------------- how it looks

const REVIEW_CODES = ["hierarchy", "spacing", "alignment", "crowded", "empty_space", "inconsistent", "colour", "unfinished", "brief_mismatch", "awkward_break"] as const;
const reviewReply = z.object({
  asks: z.array(z.object({ n: z.coerce.number().int(), seen: z.string().catch("").default(""), done: z.enum(["yes", "partly", "no"]) })).catch([]).default([]),
  issues: z.array(z.object({ code: z.string(), severity: z.string(), where: z.string().max(200).default(""), fix: z.string().max(300).default("") })).max(12).catch([]).default([]),
});

/**
 * A second opinion on the finished pages. It answers one narrow question for each thing asked for, because models judge a single visible fact far
 * better than a page as a whole. It can ask for a change; it can never approve a page that failed the code checks.
 */
export async function reviewPages(deps: AgentDeps, args: { images: Buffer[]; brief: Brief; kind: DocumentKind; signal?: AbortSignal }): Promise<ReviewReport> {
  const asks = args.brief.asks ?? [];
  const prompt = `You are checking the finished pages of a ${args.kind === "letter" ? "cover letter" : "resume"}. Each image is one page, in order. Text size, contrast, clipping and page count have already been measured and are fine.

${asks.length ? `The person asked for these things. For each one, first say what you actually see on the page that answers it, then judge it:\n${asks.map((item, i) => `${i + 1}. ${item}`).join("\n")}` : `What was asked for: ${JSON.stringify((args.brief.styleRequest || "A clean, well made page.").slice(0, 1_200))}`}

Return only JSON: {"asks":[{"n":1,"seen":"what is on the page","done":"yes|partly|no"}],"issues":[{"code":"","severity":"blocking|minor","where":"the section or element","fix":"one concrete change to size, spacing, colour or position"}]}
- done: "yes" only when you can point to it on the page and "seen" says where. "no" when it is missing or on the wrong side or in the wrong colour.
- issues: at most 3. Codes: ${REVIEW_CODES.join(", ")}. "blocking" only when an ordinary reader would notice at first glance that something is wrong: things that collide, a large hole in the middle of a page, a column nearly empty beside a full one, a heading that cannot be told from body text.
- Empty space at the end of the last page is normal. Do not comment on wording. Return an empty list when the page is good.`;
  try {
    const reply = reviewReply.parse(readJson(await deps.complete({ purpose: "review", prompt, images: args.images, signal: args.signal })));
    const answers = asks.flatMap((ask, i) => { const found = reply.asks.find((item) => item.n === i + 1); // A yes that says it is missing is a no, and a yes with nothing seen is no answer.
      if (!found || (found.done === "yes" && !found.seen.trim())) return [];
      const denied = found.done === "yes" && /^(?:no\b|none\b|not (?:visible|present|shown|there)|there (?:is|are) no|missing|absent|nothing\b|cannot|can't|unable)/i.test(found.seen.trim());
      return [{ ask, done: denied ? "no" as const : found.done, why: found.seen.slice(0, 200) }]; });
    const score = answers.length ? answers.reduce((sum, item) => sum + (item.done === "yes" ? 1 : item.done === "partly" ? 0.5 : 0), 0) / answers.length : null;
    return {
      status: "reviewed", briefMatch: score === null ? null : Math.round(score * 3), asks: answers,
      issues: reply.issues.filter((issue) => (REVIEW_CODES as readonly string[]).includes(issue.code) && issue.fix).slice(0, 3).map((issue) => ({ code: issue.code, severity: issue.severity === "blocking" ? "blocking" : "minor", where: issue.where, fix: issue.fix })),
    };
  } catch {
    args.signal?.throwIfAborted();
    return { status: "unavailable", briefMatch: null, issues: [] };
  }
}
