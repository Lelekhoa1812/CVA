import { z } from "zod";
import { extractJsonCandidate, getModel } from "@/lib/ai";
import { checkDraftClaims } from "@/lib/generate/claim-check";
import { dataBlock } from "@/lib/prompt-data";
import { applyContentReply, contentReply } from "./content";
import { parseColour, readable, similar, tintOf } from "./colour";
import { FONTS, FONT_IDS, findFont } from "./font-catalog";
import { allBlocks } from "./grounding";
import { parseInstruction, reorder } from "./instruction";
import { sanitiseCss, sanitiseHtml, type Dropped } from "./sanitise";
import { APPROVED_LABELS, PARAM_RANGES, SEEDS, SEED_IDS, getSeed, seedDesign, seedForLook, suggestSeed } from "./templates";
import { SECTION_IDS, type Brief, type ContactField, type ContentDoc, type Design, type DocumentKind, type FactSnapshot, type ReviewReport, type SectionId } from "./types";

// Motivation vs Logic:
// Motivation: an open-ended agent with tools is hard to bound and hard to test, and the models here have no dependable tool calling.
// Logic: four narrow questions, each with a strict answer that code checks: what is wanted, the wording, the look, and what is wrong with the
// page. Everything goes through one `complete` function, so tests can stand in for the models.

export type ModelRequest = { purpose: "brief" | "content" | "design" | "review"; prompt: string; images?: Buffer[]; signal?: AbortSignal };
export type AgentDeps = {
  complete(request: ModelRequest): Promise<string>;
  checkClaims(args: { content: ContentDoc; facts: FactSnapshot; signal?: AbortSignal }): Promise<string | null>;
};

const TIMEOUT_MS = { brief: 40_000, content: 120_000, design: 120_000, review: 70_000 } as const;

export const liveDeps: AgentDeps = {
  async complete({ purpose, prompt, images = [], signal }) {
    const timeoutMs = TIMEOUT_MS[purpose];
    const limit = AbortSignal.timeout(timeoutMs);
    const result = await getModel(purpose === "brief" ? "hard" : "document").generateContent({
      contents: [{ role: "user", parts: [{ text: prompt }, ...images.map((image) => ({ inlineData: { data: image.toString("base64"), mimeType: "image/png" } }))] }],
      signal: signal ? AbortSignal.any([signal, limit]) : limit, timeoutMs,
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
  try { return JSON.parse(candidate); } catch { /* repaired below */ }
  // Common slips from mid-size models: a trailing comma, or a raw line break inside a string.
  return JSON.parse(candidate.replace(/,\s*([}\]])/g, "$1").replace(/"(?:[^"\\]|\\.)*"/g, (value) => value.replace(/\n/g, "\\n").replace(/\t/g, " ")));
}

export type Job = { jobTitle: string; company: string; jobText: string };
const jobBlock = (job: Job) => [job.jobTitle && dataBlock("Job title", job.jobTitle, 200), job.company && dataBlock("Employer", job.company, 200), job.jobText && dataBlock("Job advertisement", job.jobText, 9_000)].filter(Boolean).join("\n");

// ---------------------------------------------------------------- what is wanted

const CONTACT_FIELDS = ["email", "phone", "linkedin", "website"] as const;
const contactFields = z.array(z.string()).catch([]).default([]).transform((list) => CONTACT_FIELDS.filter((field) => list.includes(field)));
const briefReply = z.object({
  intent: z.enum(["style", "content", "both", "question"]), maxPages: z.number().int().min(1).max(6).nullable().optional(), styleRequest: z.string().max(1_500).default(""), contentRequest: z.string().max(1_500).default(""),
  stated: z.array(z.string().max(1_500)).max(8).default([]), updateFromProfile: z.boolean().default(false), hideContacts: contactFields, showContacts: contactFields, columns: z.number().int().min(1).max(2).nullable().optional(), reply: z.string().max(900).default(""),
});

export async function readBrief(deps: AgentDeps, args: { message: string; kind: DocumentKind; creating: boolean; history: string[]; content: ContentDoc | null; facts: FactSnapshot; signal?: AbortSignal }): Promise<Brief> {
  const parsed = parseInstruction(args.message);
  if (parsed.simple && !args.creating) return parsed;
  const prompt = `You read one message from a person working on their ${args.kind === "letter" ? "cover letter" : "resume"} and say what they want. You do not do the work.

Return only JSON:
{"intent":"style|content|both|question","maxPages":null,"columns":null,"styleRequest":"","contentRequest":"","stated":[],"updateFromProfile":false,"hideContacts":[],"showContacts":[],"reply":""}

- intent: "style" when only the look, layout, order of sections or number of pages changes. "content" when any wording, item or fact changes (shorten, rewrite, remove a job, tailor to a job, change tone). "both" when both. "question" when they only ask something and nothing should change.
- styleRequest: the look they want, in your own words, complete and concrete. Empty when none.
- contentRequest: the wording change they want, complete. Empty when none.
- stated: facts about themselves or exact replacement wording that they give in this message, copied word for word from the message. Never include instructions or style.
- updateFromProfile: true only when they ask to bring in changes from their saved profile.
- maxPages: a page limit they state in this message, otherwise null. columns: 1 or 2 only if they say so, otherwise null.
- hideContacts, showContacts: which of "email", "phone", "linkedin", "website" they ask to leave off, or to put back. "Don't remove my email" is not a request to hide it.
- reply: only for "question": a short, direct answer in plain Australian English. You cannot change names, employers, job titles, dates, schools or contact details here; those are edited in Your Profile and then brought in with "use my latest profile details". If they ask for such a change, use intent "question" and tell them that.

${args.creating ? "This is the first message, so the document is being created now. Use intent \"both\"." : ""}
${args.history.length ? dataBlock("Earlier messages from the person, oldest first", args.history.slice(-6).join("\n---\n"), 3_000) : ""}
${dataBlock("Jobs and projects in the profile", [...args.facts.experience.map((item) => `${item.role}, ${item.company}`), ...args.facts.projects.map((item) => item.name)].join("\n"), 2_000)}
${dataBlock("Message", args.message, 4_000)}`;
  try {
    const reply = briefReply.parse(readJson(await deps.complete({ purpose: "brief", prompt, signal: args.signal })));
    const settled = [...(parsed.wants.hideContacts ?? []), ...(parsed.wants.showContacts ?? [])];
    const contacts = (own: ContactField[] | undefined, read: ContactField[]) => { const list = [...(own ?? []), ...read.filter((field) => !settled.includes(field))]; return list.length ? list : undefined; };
    const intent = args.creating ? "both" : parsed.refreshProfile || reply.updateFromProfile ? "both" : reply.intent === "question" && !reply.reply ? "style" : reply.intent;
    return {
      ...parsed, intent, simple: false, refreshProfile: parsed.refreshProfile || reply.updateFromProfile, stated: reply.stated, reply: reply.reply,
      maxPages: parsed.maxPages !== undefined ? parsed.maxPages : reply.maxPages ?? undefined,
      wants: { ...parsed.wants, ...(parsed.wants.columns || !reply.columns ? {} : { columns: reply.columns as 1 | 2 }), hideContacts: contacts(parsed.wants.hideContacts, reply.hideContacts), showContacts: contacts(parsed.wants.showContacts, reply.showContacts) },
      styleRequest: reply.styleRequest || (intent === "content" ? "" : args.message), contentRequest: reply.contentRequest || (intent === "style" ? "" : args.message),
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
    : { summary: content.summary?.text ?? null, experience: bullets(content.experience), projects: bullets(content.projects), education: content.education, skills: content.skills, showLanguages: content.showLanguages });
}

const WRITING = `Writing rules:
- Plain Australian English. Specific and calm. No clichés ("passionate", "proven track record", "dynamic", "leverage", "spearheaded"), no exaggeration, no em dashes.
- Every statement must be supported by the facts below. Never add a figure, tool, employer, qualification, result or responsibility that is not there. Do not combine two facts into a new claim. A number may only be repeated exactly.
- Never promote the person: write "led", "managed" or "oversaw" only where the facts say so, about the same thing and the same size (one 60 bed home is not "60-bed facilities").
- State what was done and its recorded result. Do not add a purpose or benefit ("to improve reliability", "ensuring quality") that the facts do not state.
- "sources" lists the ids of the facts each piece of text uses (e1, p2, m1, summary, skills).
- The page prints names, employers, job titles, dates, schools and contact details by itself. Do not return them as fields.`;

export async function writeContent(deps: AgentDeps, args: { base: ContentDoc; facts: FactSnapshot; job: Job; request: string; creating: boolean; maxPages: number | null; problems: string[]; signal?: AbortSignal }): Promise<{ content: ContentDoc; note: string }> {
  const letter = args.base.kind === "letter";
  const shape = letter
    ? `{"letter":{"greeting":"Dear hiring team,","paragraphs":[{"text":"","sources":["e1"]}],"closing":"Kind regards,"},"note":""}`
    : `{"summary":{"text":"","sources":["e1"]},"experience":[{"id":"e1","bullets":[{"text":"","sources":["e1"]}]}],"projects":[{"id":"p1","bullets":[{"text":"","sources":["p1"]}]}],"education":["d1"],"skills":[{"label":"","items":[""]}],"showLanguages":true,"note":""}`;
  const guide = letter
    ? `A cover letter body of three or four paragraphs, 200 to 300 words, first person. Open with the role and the strongest relevant evidence. Then one or two paragraphs of specific evidence that answer what the advertisement asks for. Close briefly. If you have no advertisement, write a letter that suits the person's own field. You may name the employer and role from the advertisement, but describe the employer only with what the advertisement says. Do not include the date, address, greeting or sign-off inside paragraphs.`
    : `A resume. Summary: two or three sentences, at most 55 words. Each bullet: one sentence, 10 to 28 words, starts with what the person did, keeps the concrete result. Up to 5 bullets for the most recent job, fewer for older ones. Keep every job unless the person asks otherwise. Keep projects that help. Group skills under one to four short labels when there are more than eight; use only skills from the facts, spelled the same way.${args.maxPages === 1 ? " It must fit one page, so be selective: at most 4 bullets for the most recent job and 2 for older ones." : " Aim for one to two pages."}`;
  const prompt = `You write the wording of a ${letter ? "cover letter" : "resume"}. Another system handles the design.

${guide}

${WRITING}

Return only JSON in this shape:
${shape}
${args.creating ? "" : "The document already exists. Change only what the request asks for. Return everything that should stay, with its wording unchanged."}
"note": one short sentence for the person about what you changed.

${dataBlock("Facts about the person", factsForPrompt(args.facts), 40_000)}
${jobBlock(args.job)}
${args.creating ? "" : dataBlock("Current wording", contentForPrompt(args.base), 24_000)}
What the person asked for (follow it within the rules above): ${JSON.stringify((args.request || (letter ? "Write the letter." : "Write the resume.")).slice(0, 4_000))}
${args.problems.length ? `Your last answer broke the rules. Fix each point and return the full JSON again:\n- ${args.problems.slice(0, 8).join("\n- ")}` : ""}`;
  const reply = contentReply.parse(readJson(await deps.complete({ purpose: "content", prompt, signal: args.signal })));
  if (letter && !reply.letter) throw new Error("No letter was returned");
  return { content: applyContentReply(args.base, args.facts, reply), note: reply.note ?? "" };
}

// ---------------------------------------------------------------- the look

const num = (range: readonly [number, number]) => z.coerce.number().transform((value) => Math.max(range[0], Math.min(range[1], value))).optional().catch(undefined);
const designReply = z.object({
  seed: z.string().optional().catch(undefined), accent: z.string().optional().catch(undefined), ink: z.string().optional().catch(undefined), muted: z.string().optional().catch(undefined), tint: z.string().optional().catch(undefined),
  bodyFont: z.string().optional().catch(undefined), headingFont: z.string().optional().catch(undefined), size: num(PARAM_RANGES.size), lineHeight: num(PARAM_RANGES.lineHeight), gap: num(PARAM_RANGES.gap), marginX: num(PARAM_RANGES.marginX), marginY: num(PARAM_RANGES.marginY),
  columns: z.coerce.number().int().min(1).max(2).optional().catch(undefined), order: z.array(z.string()).optional().catch(undefined), sidebar: z.array(z.string()).optional().catch(undefined), labels: z.record(z.string(), z.string()).optional().catch(undefined),
  note: z.string().max(400).optional().catch(undefined),
});

const VOCABULARY = `Structure (fixed class names):
.page > .head( .ident( h1.name, p.headline ), ul.contact > li > a ) then .cols > .main (and .side when there are two columns).
Each section: section.section[data-section="experience"] > h2.label, .body. Sections: summary, experience, projects, education, skills, languages.
Entries: article.entry > .entry-head( .who( h3.title = job title, p.org = employer ), .meta( p.dates, p.place ) ), ul.bullets > li. Summary and languages: p.prose. Skills: .group( .group-label, .group-items ).
Letter: .letter( .date, .recipient, .greeting, .paras > .para, .signoff( .closing, .signature ) ).
Variables: --accent --accent-text (accent dark enough for text) --on-accent (text on an accent background) --ink --muted --tint (pale wash) --font-body --font-heading --gap (spacing multiplier) --mx (side margin).`;

/** Small, tested pieces for looks people often ask for. Exported so the tests can print each one with every design. */
export const RECIPES: Record<string, string> = {
  "a pale band behind the name": ".head{background-color:var(--tint);border:none;padding:1.1em 1.3em}\n.name{color:var(--ink)}\n.headline,.contact,.contact a{color:var(--muted)}",
  "a solid colour band behind the name": ".head{background-color:var(--accent);border:none;padding:1.1em 1.3em}\n.name,.headline,.contact,.contact a{color:var(--on-accent)}",
  "centred headings": ".label{display:block;text-align:center}",
  "a centred top": ".head{display:block;text-align:center}\n.contact{justify-content:center;text-align:center}",
  "thin lines between sections": ".section{border-top:.5pt solid var(--accent);padding-top:calc(var(--gap)*.7em)}\n.section:first-child{border-top:none}",
  "small capitals for headings": ".label{text-transform:uppercase;letter-spacing:.06em}",
};

const CSS_RULES = `CSS rules:
- Sizes in em, borders in pt. Spacing between blocks as calc(var(--gap) * 1em) so the page can be fitted.
- Allowed: colours, borders, backgrounds, padding, margin (not negative), font size, weight, style, text-transform, letter-spacing (at most 0.08em), text-align, display block/flex/grid, grid-template-columns, gap, alignment, list-style-type, ::before and ::after with content:"" for lines and shapes.
- Not allowed: position, float, order, reversed directions, overflow, opacity, transform, url(), @ rules, text in content.
- Pieces that work, to use or adapt when the request calls for them (harbour already has a full width band, so there keep its padding and change only the colours):
${Object.entries(RECIPES).map(([name, css]) => `  ${name}: ${css.replace(/\n/g, " ")}`).join("\n")}
- Nothing smaller than 0.9em. Text needs strong contrast. Keep one column of text unless two are asked for.`;

export async function designPage(deps: AgentDeps, args: { current: Design | null; kind: DocumentKind; brief: Brief; job: Job; facts: FactSnapshot; content: ContentDoc; feedback: string[]; signal?: AbortSignal }): Promise<{ design: Design; note: string; dropped: Dropped[]; usedCss: boolean }> {
  const creating = !args.current;
  const suggested = args.brief.wants.seed ?? suggestSeed(args.kind, `${args.job.jobTitle} ${args.brief.styleRequest} ${args.facts.experience[0]?.role ?? ""}`);
  // Models tend to recolour the design they are shown, so a look with its own character starts from a design that has it.
  const look = args.brief.wants.seed ? null : seedForLook(args.brief.styleRequest);
  const current = !args.current ? seedDesign(look ?? suggested) : look && look !== args.current.seed
    ? { ...seedDesign(look, args.current.page), labels: { ...args.current.labels }, order: [...args.current.order], columns: args.current.columns, sidebar: [...args.current.sidebar] }
    : args.current;
  const seed = getSeed(current.seed);
  const prompt = `You are a typographer. Design a ${args.kind === "letter" ? "cover letter" : "resume"} that a careful reader would call well made: clear hierarchy, consistent spacing, restrained colour, comfortable reading. You choose the look; the words are fixed and printed by code.

Starting designs:
${SEEDS.map((item) => `- ${item.id}: ${item.description}`).join("\n")}

Fonts: ${FONT_IDS.map((id) => `${id} (${FONTS[id].feel}${FONTS[id].displayOnly ? "; names and headings only" : ""})`).join(", ")}.

${VOCABULARY}

${CSS_RULES}

Answer with one JSON object holding only what should differ from the current design:
{"seed":"","accent":"#rrggbb","ink":"#rrggbb","muted":"#rrggbb","tint":"#rrggbb","bodyFont":"","headingFont":"","size":10.5,"lineHeight":1.4,"gap":1,"marginX":20,"marginY":17,"columns":1,"order":["summary","experience"],"sidebar":["skills"],"labels":{"projects":"Selected projects"},"note":"one short sentence for the person about the look"}
Ranges: size 9.5 to 12.5 pt, lineHeight 1.2 to 1.7, gap 0.5 to 2, marginX 10 to 34 mm, marginY 9 to 30 mm.
Then, only if the variables cannot give the look that was asked for, add one \`\`\`css block. It is applied after the starting design's own styles and replaces any earlier custom CSS, so include everything custom you want to keep.

Rules of judgement:
- Do exactly what was asked. Go through the request phrase by phrase: anything about bands, lines, alignment, capitals or weight needs CSS, because the variables cannot do it.
- "ink" is the body text and stays near black. Put the requested colour in "accent".
- Keep everything that was not mentioned.
- Change the starting design only when the request calls for a different character.
- Prefer few, deliberate moves. One accent colour. No boxes around everything, no decoration for its own sake.

Current design: ${JSON.stringify({ seed: current.seed, ...current.params, columns: current.columns, order: current.order, sidebar: current.sidebar, labels: current.labels })}
Styles of the current starting design:
${seed.css.trim()}
${current.css ? `Custom CSS in force now:\n${current.css}` : ""}
Content: ${args.kind === "letter" ? `${args.content.letter?.paragraphs.length ?? 0} paragraphs` : `${args.content.experience.length} jobs, ${args.content.projects.length} projects, ${args.content.skills.length} skill groups`}. ${args.brief.maxPages ? `Must fit ${args.brief.maxPages} page${args.brief.maxPages === 1 ? "" : "s"}.` : ""}
${args.job.jobTitle ? dataBlock("Job applied for", args.job.jobTitle, 200) : ""}
Request: ${JSON.stringify((args.brief.styleRequest || (creating ? "Choose a look that suits this person and job." : "Keep the look.")).slice(0, 2_000))}
${args.feedback.length ? `The last attempt had these problems. Fix them and change nothing else:\n- ${args.feedback.slice(0, 8).join("\n- ")}` : ""}`;
  const text = await deps.complete({ purpose: "design", prompt, signal: args.signal });
  const block = (name: string) => text.match(new RegExp(`\`\`\`${name}\\s*([\\s\\S]*?)\`\`\``, "i"))?.[1] ?? "";
  const cssText = block("css");
  const reply = designReply.parse(readJson(text.replace(/```css[\s\S]*?```/gi, "").replace(/```html[\s\S]*?```/gi, "")));
  const css = sanitiseCss(cssText);
  const html = sanitiseHtml(block("html"));
  const design = mergeDesign(current, reply, args.brief);
  if (cssText) design.css = css.css;
  if (html.html) design.html = html.html;
  return { design: applyWants(design, args.brief.wants), note: reply.note ?? "", dropped: [...css.dropped, ...html.dropped], usedCss: Boolean(design.css) };
}

function sections(list: string[] | undefined): SectionId[] | null {
  const ids = [...new Set((list ?? []).map((item) => item.toLowerCase().trim()))].filter((item): item is SectionId => (SECTION_IDS as readonly string[]).includes(item));
  return ids.length ? ids : null;
}

export function mergeDesign(current: Design, reply: z.infer<typeof designReply>, brief: Brief): Design {
  const changedSeed = reply.seed && SEED_IDS.includes(reply.seed) && reply.seed !== current.seed;
  // The tinted two-column design is only for people who asked for two columns.
  const seedId = changedSeed && !(getSeed(reply.seed!).columns === 2 && brief.wants.columns !== 2 && current.columns !== 2) ? reply.seed! : current.seed;
  const base = seedId === current.seed ? structuredClone(current) : { ...seedDesign(seedId, current.page), labels: { ...current.labels }, columns: current.columns, order: [...current.order] };
  const colour = (value: string | undefined, fallback: string) => parseColour(value) ?? fallback;
  const font = (value: string | undefined, fallback: string, body: boolean) => { const id = value ? findFont(value)?.id : undefined; return id && !(body && FONTS[id].displayOnly) ? id : fallback; };
  const p = base.params;
  const accent = colour(reply.accent, p.accent);
  const tint = parseColour(reply.tint);
  base.params = {
    accent, ink: colour(reply.ink, p.ink), muted: colour(reply.muted, p.muted),
    // A wash too dark to read on would fail the contrast check, so it is made from the accent instead.
    tint: tint && readable("#333333", tint) === "#333333" ? tint : accent === p.accent ? p.tint : tintOf(accent),
    bodyFont: font(reply.bodyFont, p.bodyFont, true), headingFont: font(reply.headingFont, p.headingFont, false),
    size: reply.size ?? p.size, lineHeight: reply.lineHeight ?? p.lineHeight, gap: reply.gap ?? p.gap, marginX: reply.marginX ?? p.marginX, marginY: reply.marginY ?? p.marginY,
  };
  const order = sections(reply.order);
  if (order) base.order = [...order, ...SECTION_IDS.filter((id) => !order.includes(id) && base.order.includes(id)), ...SECTION_IDS.filter((id) => !order.includes(id) && !base.order.includes(id))];
  const sidebar = sections(reply.sidebar);
  if (sidebar) base.sidebar = sidebar;
  for (const [id, label] of Object.entries(reply.labels ?? {})) {
    const section = sections([id])?.[0];
    const clean = label.replace(/\s+/g, " ").trim();
    if (!section || !clean || clean.length > 40) continue;
    // A section name could carry a claim ("Award-winning work"), so it must be a known one or the person's own words.
    if (APPROVED_LABELS[section].some((item) => item.toLowerCase() === clean.toLowerCase()) || brief.styleRequest.toLowerCase().includes(clean.toLowerCase())) base.labels[section] = clean;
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
export function applyWants(input: Design, wants: Brief["wants"]): Design {
  let design = structuredClone(input);
  if (wants.seed && wants.seed !== design.seed) design = { ...seedDesign(wants.seed, design.page), labels: design.labels, order: design.order };
  if (wants.columns && wants.columns !== design.columns) {
    design.columns = wants.columns;
    if (wants.columns === 2 && !design.sidebar.length) design.sidebar = ["skills", "education", "languages"];
  }
  if (wants.columns === 1 && getSeed(design.seed).columns === 2) design = { ...design, seed: "harbour", css: "" };
  if (wants.page) design.page = wants.page;
  if (wants.not?.accents?.some((colour) => similar(design.params.accent, colour)) && !wants.accent) { design.params.accent = plainAccent(wants.not.accents); design.params.tint = tintOf(design.params.accent); }
  if (wants.accent) { if (!similar(design.params.accent, wants.accent) || !similar(readable(design.params.accent), readable(wants.accent))) design.params.accent = wants.accent; design.params.tint = tintOf(design.params.accent); }
  if (wants.bodyFont) design.params.bodyFont = wants.bodyFont;
  if (wants.headingFont) design.params.headingFont = wants.headingFont;
  if (!wants.bodyFont) design.params.bodyFont = otherFont(design.params.bodyFont, wants.not?.bodyFonts);
  if (!wants.headingFont) design.params.headingFont = otherFont(design.params.headingFont, wants.not?.headingFonts);
  if (wants.size) design.params.size = Math.max(PARAM_RANGES.size[0], Math.min(PARAM_RANGES.size[1], wants.size));
  design.order = reorder(design.order, wants);
  const tail = ".label{color:var(--accent-text)}";
  if (wants.colourHeadings && !design.css.endsWith(tail)) design.css = `${design.css}${design.css ? "\n" : ""}${tail}`;
  return design;
}

/** What code could not give exactly as asked, in plain words. */
export function wantNotes(message: string, wants: Brief["wants"]): string[] {
  const notes: string[] = [];
  const lower = message.toLowerCase();
  for (const id of new Set([wants.bodyFont, wants.headingFont])) {
    const font = id && id in FONTS ? FONTS[id as keyof typeof FONTS] : null;
    const asked = font && !lower.includes(font.family.toLowerCase()) ? font.aliases.filter((name) => lower.includes(name)).sort((a, b) => b.length - a.length)[0] : null;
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
  briefMatch: z.coerce.number().min(0).max(3).nullable().default(null),
  issues: z.array(z.object({ code: z.string(), severity: z.string(), where: z.string().max(200).default(""), fix: z.string().max(300).default("") })).max(12).default([]),
});

/** A second opinion on the finished pages. It can ask for a change; it can never approve a page that failed the code checks. */
export async function reviewPages(deps: AgentDeps, args: { images: Buffer[]; brief: Brief; kind: DocumentKind; signal?: AbortSignal }): Promise<ReviewReport> {
  const prompt = `You are checking the finished pages of a ${args.kind === "letter" ? "cover letter" : "resume"} before it is sent. Look at the images. Text size, contrast, clipping and page count have already been measured and are fine.

What was asked for: ${JSON.stringify((args.brief.styleRequest || "A clean, well made page.").slice(0, 1_500))}

Return only JSON: {"briefMatch":0-3,"issues":[{"code":"","severity":"blocking|minor","where":"the section or element","fix":"one concrete change to size, spacing, colour or alignment"}]}
Codes: ${REVIEW_CODES.join(", ")}.
- briefMatch: 3 fully matches what was asked, 2 mostly, 1 partly, 0 not at all.
- "blocking" only when an ordinary reader would notice something is wrong at first glance: things that collide, a heading that cannot be told from body text, a request plainly not carried out.
- Empty space at the end of the last page is normal. Do not comment on wording. Return an empty list when the page is good. At most 4 issues.`;
  try {
    const reply = reviewReply.parse(readJson(await deps.complete({ purpose: "review", prompt, images: args.images, signal: args.signal })));
    return {
      status: "reviewed", briefMatch: reply.briefMatch,
      issues: reply.issues.filter((issue) => (REVIEW_CODES as readonly string[]).includes(issue.code) && issue.fix).slice(0, 4).map((issue) => ({ code: issue.code, severity: issue.severity === "blocking" ? "blocking" : "minor", where: issue.where, fix: issue.fix })),
    };
  } catch {
    args.signal?.throwIfAborted();
    return { status: "unavailable", briefMatch: null, issues: [] };
  }
}
