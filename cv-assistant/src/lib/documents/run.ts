import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { CareerDocumentModel } from "@/lib/models/CareerDocument";
import { DocumentRunModel, type DocumentRun } from "@/lib/models/DocumentRun";
import { DocumentVersionModel, type DocumentVersion } from "@/lib/models/DocumentVersion";
import { UserModel } from "@/lib/models/User";
import { designPage, applyWants, liveDeps, readBrief, reviewPages, startingDesign, wantNotes, withLayout, writeContent, checkWording, type AgentDeps, type WordingGap, type Job, type Plan } from "./agent";
import { reportFailure, reportOutcome } from "@/lib/report";
import { splitSentences } from "@/lib/text/sentences";
import { addressLetter, dropRecital, draftFaults, fillLetter, hollowSentences, proveLetter, roleMissing, settleLetter, tooShort, unprovable, type Verdict, proveLines, unprovedLines } from "./letter";
import { splitLetterClauses } from "./specificity";
import { LayoutError } from "./bind";
import { ChromiumUnavailable } from "./browser";
import { describeChanges, leftOut } from "./changes";
import { acceptStated, applyContacts, supportedTitle, askedForAll, plainLetter, rebase, restoreCuts, hasFewLines, withEverything, rememberMissingLines, trimContent, putBack, bodyWords, LEAST_WORDS, shortenFor, wordsIn } from "./content";
import { allSourceIds, buildSnapshot, contentHash, snapshotHash, sourceText, verbatimContent } from "./facts";
import { listedLines } from "./listed";
import { allBlocks, checkContent, inventedFigures, repairContent, type Advert } from "./grounding";
import { pdfToImages } from "./pdf-read";
import { renderDesigned, UndrawableText, type Rendered, type RenderRequest } from "./render";
import { undrawable } from "./fonts";
import { renderBasic } from "./basic-pdf";
import { blocksFor } from "./bind";
import { reorder } from "./instruction";
import { completeLayout } from "./layout";
import { boldForField, checkAsk, lostAsks, moveSection, newAsks, strayed, verifyStats } from "./planner";
import { photoFor, photoUrl } from "./photo";
import { suggestSeed } from "./templates";
import { LIMITS, type Brief, type CheckReport, type ContentDoc, type Design, type DocumentKind, type FactSnapshot, type ReviewReport, type RunStep } from "./types";

// Motivation vs Logic:
// Motivation: a serverless function can stop at any moment. A turn takes one to three minutes and must neither be lost nor done twice.
// Logic: the run is a small state machine in MongoDB. Each step writes its result and the next step's name in one conditional update that only
// the current owner of an uncancelled run can make. An owner renews a short lease while it works. When the lease runs out, whoever asks
// about the run next takes it over from the last saved step. Budgets are counted in the database before the work, so a restart cannot
// spend them twice. With no scheduler, a dead run waits until the person looks at the document again.

export const LEASE_MS = 25_000;
const HEARTBEAT_MS = 2_500;
/** The routes may run for 300 s. A step starts only when its slowest case still fits; otherwise the next request carries on. */
const INVOCATION_MS = 285_000;
/** A run taken up this often without getting anywhere keeps killing its workers. */
export const MAX_CLAIMS = 8;
const SLOWEST_MS: Record<RunStep, number> = { brief: 45_000, content: 230_000, design: 125_000, render: 75_000, review: 80_000, publish: 20_000 };
const MAX_STEP_STARTS = 3;

/** One thing asked for that the page does not show, or shows only in part. */
type Unmet = { ask: string; why: string; part: boolean; never?: boolean; lost?: boolean };
/** Faults that do not stop a page, but that the designer gets a chance to fix. */
const UNTIDY = new Set(["hole", "crossing"]);
type Candidate = { id: string; attempt: number; /** Set when the only fault is its length. */ onlyLong?: number; ready?: boolean; passed: boolean; blocking: number; reviewed: boolean; /** Faults that block, then those that only warn. */ faults?: number; soft?: number; /** Large empty areas inside the page. */ holes?: string[]; unmet?: Unmet[]; met?: string[] };
export type RunState = {
  brief?: Brief;
  baseId?: string | null;
  content?: ContentDoc;
  /** A title asked for under the name that the profile does not support. It is said once, and never asked for again. */
  refusedTitle?: string;
  /** The full wording before anything was cut to fit. */
  facts?: FactSnapshot;
  design?: Design;
  maxPages?: number | null;
  notes: string[];
  warnings: string[];
  feedback: string[];
  /** Rounds of design. The first may make two drafts. */
  designTries: number;
  /** Drafts still to be printed. */
  queue?: Design[];
  cannot?: string[];
  trims: number;
  /** Lines have been put back once after a page came out with room to spare. */
  /** How many times lines cut to fit have gone back in because there was room. */
  refills?: number;
  candidates: Candidate[];
  plain?: boolean;
  /** The design in hand is a ready-made one, because no usable design arrived. */
  ready?: boolean;
  modelFailed?: boolean;
  /** Wishes about the wording that the finished text does not meet. */
  wording?: WordingGap[];
};
export const emptyState = (): RunState => ({ notes: [], warnings: [], feedback: [], designTries: 0, trims: 0, candidates: [] });

type Deps = AgentDeps & {
  render(request: RenderRequest): Promise<Rendered>;
  basic(request: Pick<RenderRequest, "design" | "content" | "facts">): Promise<Omit<Rendered, "images">>;
  onStep?(step: RunStep, phase: "start" | "saved"): Promise<void> | void;
};
export const defaultDeps: Deps = { ...liveDeps, render: renderDesigned, basic: renderBasic };

/** The run was cancelled, or another worker has it. */
class Lost extends Error {}
class BudgetSpent extends Error {}

type Loaded = DocumentRun & { _id: Types.ObjectId };
type Next = { step: RunStep; message: string } | { finish: "done" | "failed"; reply: string; versionId?: Types.ObjectId | null; versionN?: number | null };
type Context = {
  run: Loaded; owner: string; deps: Deps; signal: AbortSignal; state: RunState; kind: DocumentKind; job: Job;
  /** Counts one unit of a budget before it is used. */
  spend(what: "renders" | "reviews" | "modelCalls", amount?: number): Promise<void>;
  say(text: string): Promise<void>;
};

const STEP_TEXT: Record<RunStep, string> = {
  brief: "Reading your request", content: "Working on the wording", design: "Working on the design", render: "Making the pages", review: "Looking over the pages", publish: "Saving this version",
};

/** Takes over a run if nobody is working on it. Exactly one caller gets it. */
async function claim(runId: string): Promise<{ run: Loaded; owner: string } | null> {
  const owner = randomUUID();
  const run = await DocumentRunModel.findOneAndUpdate(
    { _id: runId, status: "running", claims: { $not: { $gte: MAX_CLAIMS } }, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }] },
    { $set: { owner, leaseUntil: new Date(Date.now() + LEASE_MS) }, $inc: { claims: 1 } },
    { returnDocument: "after" },
  ).lean();
  return run ? { run: run as unknown as Loaded, owner } : null;
}

/** Works on a run until it ends, is cancelled, or this invocation should stop. Safe to call at any time, any number of times. */
export async function advanceRun(runId: string, deps: Deps = defaultDeps): Promise<void> {
  const claimed = await claim(runId);
  if (!claimed) return;
  const { owner } = claimed;
  let { run } = claimed;
  const controller = new AbortController();
  const startedAt = Date.now();
  let counted = startedAt;
  const mine = { _id: run._id, owner, status: "running" as const };
  const heartbeat = setInterval(() => {
    const now = Date.now();
    const spent = now - counted;
    counted = now;
    DocumentRunModel.updateOne(mine, { $set: { leaseUntil: new Date(now + LEASE_MS) }, $inc: { "used.activeMs": spent } })
      .then((result) => { if (!result.matchedCount) controller.abort(new Lost()); })
      .catch(() => undefined);
  }, HEARTBEAT_MS);
  try {
    const document = await CareerDocumentModel.findOne({ _id: run.documentId, userId: run.userId }).lean();
    if (!document) { await finish(run, owner, { finish: "failed", reply: "This document was deleted." }); return; }
    const job: Job = { jobTitle: document.jobTitle, company: document.company, jobText: document.jobText };
    for (let first = true; first || Date.now() - startedAt + SLOWEST_MS[run.step as RunStep] < INVOCATION_MS; first = false) {
      const step = run.step as RunStep;
      const started = await DocumentRunModel.findOneAndUpdate({ ...mine, step }, { $inc: { stepStarts: 1 }, $set: { message: STEP_TEXT[step] } }, { returnDocument: "after" }).lean();
      if (!started) return;
      run = started as unknown as Loaded;
      const state: RunState = { ...emptyState(), ...((run.state as RunState | null) ?? {}) };
      const context: Context = {
        run, owner, deps, signal: controller.signal, state, kind: document.kind as DocumentKind, job,
        async spend(what, amount = 1) {
          const limit = what === "renders" ? LIMITS.renders : what === "reviews" ? LIMITS.reviews : LIMITS.modelCalls;
          const result = await DocumentRunModel.updateOne({ ...mine, [`used.${what}`]: { $lte: limit - amount }, "used.activeMs": { $lt: LIMITS.activeMs } }, { $inc: { [`used.${what}`]: amount } });
          if (result.matchedCount) return;
          if (await DocumentRunModel.exists(mine)) throw new BudgetSpent(what);
          throw new Lost();
        },
        async say(text) {
          await DocumentRunModel.updateOne(mine, { $set: { message: text } });
        },
      };
      await deps.onStep?.(step, "start");
      let next: Next;
      try {
        // A step that has died three times is not tried the same way again.
        next = run.stepStarts > MAX_STEP_STARTS ? await giveUp(context, "This step kept stopping.") : await STEPS[step](context);
      } catch (error) {
        controller.signal.throwIfAborted();
        if (error instanceof Lost) throw error;
        if (!(error instanceof BudgetSpent)) reportFailure("document", error, { step });
        next = await giveUp(context, error instanceof BudgetSpent ? "I reached the limit for one request." : "Something went wrong while making the pages.");
      }
      if ("finish" in next) { await finish(run, owner, next); return; }
      const done = { step, text: doneText(step, state), at: new Date() };
      const saved = await DocumentRunModel.findOneAndUpdate({ ...mine, step }, { $set: { step: next.step, state, stepStarts: 0, message: next.message }, $push: { progress: { $each: [done], $slice: -20 } } }, { returnDocument: "after" }).lean();
      if (!saved) return;
      run = saved as unknown as Loaded;
      await deps.onStep?.(step, "saved");
    }
    // Out of time here, not out of budget: let go so the next poll carries on at once. Steps were saved, so this claim is not held against it.
    await DocumentRunModel.updateOne(mine, { $set: { leaseUntil: null, owner: "" }, $inc: { claims: -1 } });
  } catch (error) {
    if (controller.signal.aborted || error instanceof Lost) return;
    reportFailure("document", error, { step: run.step, stopped: true });
    // The lease is left to run out, and the next request resumes from the last saved step.
  } finally {
    clearInterval(heartbeat);
    await sweep(run._id).catch(() => undefined);
  }
}

/** A run cancelled or deleted while it was printing may have saved one more draft. */
async function sweep(runId: Types.ObjectId) {
  if (!(await DocumentRunModel.exists({ _id: runId, status: "running" }))) await DocumentVersionModel.deleteMany({ runId, status: "candidate" });
}

function doneText(step: RunStep, state: RunState): string {
  if (step === "brief") return "Read your request";
  if (step === "content") return "Wording ready and checked against your profile";
  if (step === "design") return "Design ready";
  if (step === "render") return state.candidates[state.candidates.length - 1]?.passed ? "Pages made and checked" : "Pages made, adjustments needed";
  if (step === "review") return "Looked over the pages";
  return "Saved";
}

async function finish(run: Loaded, owner: string, next: Extract<Next, { finish: string }>) {
  const ended = await DocumentRunModel.updateOne(
    { _id: run._id, owner, status: "running" },
    { $set: { status: next.finish, reply: next.reply, versionId: next.versionId ?? null, versionN: next.versionN ?? null, state: null, message: "", leaseUntil: null, finishedAt: new Date() } },
  );
  if (!ended.matchedCount) return;
  reportOutcome("document", next.finish, { step: run.step, renders: run.used?.renders, reviews: run.used?.reviews, modelCalls: run.used?.modelCalls, seconds: Math.round((run.used?.activeMs ?? 0) / 1000), published: Boolean(next.versionId) });
  await release(run._id, run.documentId, run.userId);
}

/** Frees the document and removes this run's unused drafts. Safe to repeat. */
export async function release(runId: Types.ObjectId, documentId: Types.ObjectId, userId: Types.ObjectId) {
  await DocumentVersionModel.deleteMany({ runId, userId, status: "candidate" });
  await CareerDocumentModel.updateOne({ _id: documentId, userId, activeRunId: runId }, { $set: { activeRunId: null } });
}

// ---------------------------------------------------------------- steps

type Base = Pick<DocumentVersion, "maxPages" | "pageCount"> & { _id: Types.ObjectId; content: ContentDoc; design: Design; facts: FactSnapshot };
async function loadBase(context: Context): Promise<Base | null> {
  if (!context.state.baseId) return null;
  return (await DocumentVersionModel.findOne({ _id: context.state.baseId, userId: context.run.userId, status: "published" }).select("content design facts maxPages pageCount").lean()) as unknown as Base | null;
}

async function profileFacts(userId: Types.ObjectId): Promise<FactSnapshot> {
  const user = await UserModel.findById(userId).select("profile").lean();
  return buildSnapshot(user?.profile);
}

const STEPS: Record<RunStep, (context: Context) => Promise<Next>> = {
  async brief(context) {
    const { run, state, deps, kind } = context;
    const document = await CareerDocumentModel.findOne({ _id: run.documentId, userId: run.userId }).select("currentVersionId").lean();
    state.baseId = document?.currentVersionId ? String(document.currentVersionId) : null;
    const base = await loadBase(context);
    const creating = !base;
    const facts = base?.facts ?? (await profileFacts(run.userId));
    if (!facts.name) return { finish: "failed", reply: "Your profile has no name yet. Add your details in Your Profile, then try again." };
    if (creating && !facts.experience.length && !facts.projects.length && !facts.education.length && !facts.summary) return { finish: "failed", reply: "Your profile has no jobs, projects, study or summary yet. Add at least one in Your Profile, then try again." };
    const unknown = undrawable(JSON.stringify([facts.name, facts.summary, facts.languages, facts.skills, facts.experience, facts.projects, facts.education]));
    // Found before any model is asked, so nobody waits minutes for a refusal.
    if (unknown.length) return { finish: "failed", reply: cannotPrint(unknown) };
    const history = (await DocumentRunModel.find({ documentId: run.documentId, userId: run.userId, _id: { $ne: run._id } }).sort({ createdAt: -1 }).limit(6).select("instruction").lean()).map((item) => item.instruction).reverse();
    const versions = base ? await versionList(run.documentId, run.userId) : [];
    const counted: AgentDeps = { ...deps, complete: async (request) => { await context.spend("modelCalls"); return deps.complete(request); } };
    const brief = await readBrief(counted, { message: run.instruction, kind, creating, history, versions, content: base?.content ?? null, facts, signal: context.signal });
    if (brief.intent === "undo") return undo(context, brief.goBackTo);
    if (brief.intent === "question" && base) return { finish: "done", reply: brief.reply || "I did not change anything." };
    const fresh = newAsks(brief.asks ?? [], base?.design.asks ?? [], run.instruction);
    state.brief = fresh.length ? { ...brief, asks: fresh } : brief;
    if (base && brief.intent === "style" && alreadySo(state.brief, base.design, base.maxPages ?? null, state.brief.exact ?? run.instruction)) {
      return { finish: "done", reply: `The page already does this: ${state.brief.asks!.map(lower).join("; ")}. I left it as it is. Tell me what should look different, such as the width, the colour or what else goes there.` };
    }
    state.maxPages = brief.maxPages !== undefined ? brief.maxPages : base?.maxPages ?? null;
    state.facts = acceptStated(facts, run.instruction, brief.stated);
    state.notes.push(...wantNotes(run.instruction, brief.wants));
    if (creating) state.notes.push(...(kind === "resume" ? facts.dropped ?? [] : []));
    return { step: "content", message: creating || brief.intent !== "style" ? STEP_TEXT.content : "Keeping your wording as it is" };
  },

  async content(context) {
    const { state, deps, kind, job, run } = context;
    const brief = state.brief!;
    const base = await loadBase(context);
    let facts = state.facts!;
    let content: ContentDoc;
    if (base) content = restoreCuts(base.content);
    else content = kind === "letter" ? plainLetter(facts, job) : verbatimContent(kind, facts);
    if (base && brief.refreshProfile) {
      const latest = { ...(await profileFacts(run.userId)), stated: facts.stated };
      content = rebase(content, facts, latest);
      facts = latest;
      state.facts = latest;
      state.notes.push("Your latest profile details are in.", ...(kind === "resume" ? latest.dropped ?? [] : []));
    }
    if (base && brief.shorter && kind === "resume" && brief.intent === "style") { brief.intent = "both"; brief.contentRequest ||= run.instruction; }
    if (base && brief.intent === "style") {
      state.content = applyContacts(content, brief.wants);
      return { step: "design", message: STEP_TEXT.design };
    }
    const rewriting = !base || Boolean(brief.contentRequest);
    if (rewriting) {
      const advert = advertOf(job);
      // The brief says what the page should hold afterwards. "Replace the second paragraph" is lost in that, so the person's own words go along.
      const request = base && brief.contentRequest ? `${brief.contentRequest}\nTheir exact message (do the wording part of it): "${run.instruction.slice(0, 1_500)}"` : brief.contentRequest || (base ? "" : run.instruction);
      const wordsOf = (doc: ContentDoc) => JSON.stringify([doc.headline, doc.letter?.greeting, doc.letter?.closing, doc.languages, doc.showLanguages, doc.education, allBlocks(doc).map((block) => block.text), doc.skills]);
      const previous = base ? content : null;
      let problems: ReturnType<typeof checkContent> = [];
      let draft: ContentDoc | null = null;
      let verdicts: Verdict[] = [];
      let proved = false;
      let gaps: WordingGap[] | null = null;
      let fixes: string[] = [];
      const wishes = brief.wordingAsks ?? [];
      const oldSentences = new Set((previous?.letter?.paragraphs ?? []).flatMap((block) => splitSentences(block.text)).flatMap((sentence) => [sentence, ...splitLetterClauses(sentence)]));
      const began = Date.now();
      // A reply with a slip in it is not an outage, so it is asked for once more.
      let unreadable = false;
      // A second attempt is worth it only while the service is quick. Otherwise code settles what failed.
      for (let attempt = 0; attempt < 2 && (attempt === 0 || Date.now() - began < (unreadable ? 100_000 : kind === "letter" ? 105_000 : 45_000)); attempt += 1) {
        try {
          await context.spend("modelCalls");
          const ask = (second: boolean, signal: AbortSignal) => writeContent(deps, { base: draft ?? content, facts, job, request, creating: !base, maxPages: state.maxPages ?? null, problems: fixes, second, signal });
          const pair = kind === "letter" && !base && attempt === 0;
          if (pair) await context.spend("modelCalls");
          const answer = pair ? await cleanerDraft(ask, (made) => draftFaults(made.content, facts, advert, job, run.instruction), context.signal) : await ask(kind === "letter", context.signal);
          const written = kind === "letter" ? { ...answer, content: dropRecital(answer.content, advert) } : answer;
          // Kept only once it has been checked, so wording never goes out unread.
          const found = checkContent(written.content, facts, advert);
          // A letter needs a body, whichever way it was lost.
          if (!base && kind === "letter" && bodyWords(written.content) < LEAST_WORDS && bodyWords(content) > bodyWords(written.content)) throw new SyntaxError("The letter has no body");
          await context.say("Checking the wording against your profile");
          let unchecked = false;
          // Proof can split into parallel parts and retry each one. Charge every actual call, not the whole proof operation once.
          const proofDeps: AgentDeps = { ...deps, complete: async (modelRequest) => {
            context.signal.throwIfAborted();
            modelRequest.signal?.throwIfAborted();
            await context.spend("modelCalls");
            context.signal.throwIfAborted();
            modelRequest.signal?.throwIfAborted();
            return deps.complete(modelRequest);
          } };
          const isFatal = (error: unknown) => error instanceof Lost;
          const [proof, missed, lines] = await Promise.all([
            // Nothing goes out unproved: what no model could check, code judges strictly, and the second reading below still runs.
            kind === "letter" ? proveLetter(proofDeps, { content: written.content, facts, advert, signal: context.signal, isFatal, onUnchecked: () => { unchecked = true; } }).catch((error) => { if (error instanceof Lost) throw error; unchecked = true; return unprovable(written.content, facts); }) : null,
            wishes.length ? context.spend("modelCalls").then(() => checkWording(deps, { asks: wishes, content: written.content, facts, signal: context.signal })).catch((error) => { if (error instanceof Lost) throw error; return null; }) : [],
            // Resume lines are proved as letter sentences are. A check that fails altogether leaves the general reading below to run.
            kind === "resume" ? proveLines(proofDeps, { content: written.content, facts, previous, signal: context.signal, isFatal }).catch((error) => { if (error instanceof Lost) throw error; context.signal.throwIfAborted(); return unprovedLines({ content: written.content, facts, previous }); }) : null,
          ]);
          context.signal.throwIfAborted();
          if (lines) found.push(...lines.problems.filter((item) => !found.some((other) => other.blockId === item.blockId)));
          const judged = [...hollowSentences(written.content), ...(proof ?? [])].filter((item, i, list) => !oldSentences.has(item.sentence) && list.findIndex((other) => other.sentence === item.sentence) === i);
          // The second draft replaces the first only when it is no worse.
          if (draft && !(previous && wordsOf(draft) === wordsOf(previous)) && found.length + judged.length > problems.length + verdicts.length && bodyWords(written.content) <= bodyWords(draft) * 1.3) break;
          [draft, problems, verdicts, proved, gaps] = [written.content, found, judged, kind === "resume" ? Boolean(lines?.checked) : proof !== null && !unchecked, missed];
          const short = kind === "letter" && !base ? tooShort(draft, facts, run.instruction) : null;
          const aim = kind === "letter" && !base ? roleMissing(draft, job.jobTitle) : null;
          // Asked for a change, and every word is the same.
          const same = previous && wordsOf(draft) === wordsOf(previous) ? `Nothing changed. Carry out what they asked: "${run.instruction.slice(0, 400)}"` : null;
          const undone = (gaps ?? []).filter((item) => !/profile does not|could not confirm/i.test(item.why)).map((item) => `They asked for this and it is not ${item.part ? "fully " : ""}done: ${item.ask}${item.why ? ` (${item.why})` : ""}. Do it as far as the facts allow.`);
          fixes = [...problems.map((item) => `"${item.text.slice(0, 160)}": ${item.problem}`), ...verdicts.map((item) => `"${item.sentence.slice(0, 160)}": ${item.problem}`), ...(same ? [same] : []), ...(short ? [short] : []), ...(aim ? [aim] : []), ...undone];
          if (!fixes.length) break;
        } catch (error) {
          context.signal.throwIfAborted();
          if (error instanceof Lost) throw error;
          if (error instanceof BudgetSpent) break;
          unreadable = error instanceof SyntaxError || (error as Error)?.name === "ZodError";
          reportFailure("document", error, { step: "content", attempt: true });
        }
      }
      if (draft) {
        const settled = kind === "letter" ? settleLetter(draft, verdicts, facts, advert, job) : { content: draft, removed: 0, reworded: 0, restored: 0 };
        const full = kind === "letter" && !base ? fillLetter(settled.content, facts, job, run.instruction) : settled.content;
        const repaired = repairContent(full, facts, kind === "letter" ? checkContent(full, facts, advert) : problems, advert, previous);
        const hollow = repaired.content.kind === "letter" && (!repaired.content.letter?.paragraphs.length || (!base && bodyWords(repaired.content) < LEAST_WORDS && bodyWords(content) > bodyWords(repaired.content)));
        content = hollow ? content : kind === "letter" ? addressLetter(repaired.content, run.instruction, job.company) : repaired.content;
        if (!hollow) state.notes.push(...repaired.notes);
        if (settled.restored && !hollow) state.notes.push(`${settled.restored === 1 ? "One sentence was" : `${settled.restored} sentences were`} replaced with wording from your profile because I could not complete its proof check.`);
        const lost = settled.removed + Math.max(0, sentencesIn(full) - sentencesIn(repaired.content));
        if (lost && !hollow) state.notes.push(`I left out ${lost === 1 ? "one sentence" : `${lost} sentences`} your profile does not back up or that only repeated the advertisement.`);
        // What was asked for is judged again on what will be printed, because a sentence that did it may be gone.
        // A draft that was mostly unsupported is not printed, and the person is told that rather than left to wonder why it is so plain.
        if (hollow) state.notes.push(base ? "Most of what was newly written is not in your profile, so your letter has not changed. Add the experience to Your Profile if you have it." : "Most of what was written for this letter is not in your profile, so it is built from your profile's own lines instead. Add the experience they ask for to Your Profile if you have it.");
        // What was asked for is judged on what will be printed, even when none of the draft survived.
        if ((lost || hollow) && wishes.length) {
          try { await context.spend("modelCalls"); gaps = await checkWording(deps, { asks: wishes, content, facts, signal: context.signal }); }
          catch (error) { context.signal.throwIfAborted(); if (error instanceof Lost) throw error; }
        }
        // Every sentence of a letter has been proved one by one. Anything else gets one general reading.
        if (!proved && allBlocks(content).some((block) => block.origin !== "verbatim")) {
          try {
            await context.spend("modelCalls", 2);
            const warning = await deps.checkClaims({ content, facts, signal: context.signal });
            if (warning) state.warnings.push(warning);
          } catch (error) {
            context.signal.throwIfAborted();
            if (error instanceof Lost) throw error;
            state.warnings.push("The wording has not had its second check. Please read it against your own experience before you send it.");
          }
        }
        context.signal.throwIfAborted();
        state.wording = gaps ?? [];
        const told = onTheirWord(content, facts, run.instruction);
        if (told.length) state.notes.push(`This is on the page because you told me, but your profile does not say it: ${told.map((item) => `"${item}"`).join("; ")}. Please check it is right before you send this.`);
      } else {
        // A message only about the look loses nothing when the wording is not touched, so there is nothing to report.
        const lookOnly = Boolean(base) && !brief.wordingAsks?.length && !WORDS_ASKED.test(run.instruction);
        state.modelFailed = !lookOnly;
        const failed = unreadable ? "The writing service sent an answer I could not use" : "The writing service did not answer";
        if (!lookOnly) state.notes.push(base ? `${failed}, so the wording has not changed. Please try again shortly.` : `${failed}, so this uses the wording from your profile. Ask me to improve it when you are ready.`);
      }
    }
    if (base && brief.shorter && kind === "resume") {
      const before = restoreCuts(base.content);
      content = shortenFor(content, before, facts, brief.shorter, job.jobText);
      // Code measured the cut, so a model that sees only the finished text has no say in whether it is shorter.
      if (wordsIn(content) < wordsIn(before)) state.wording = (state.wording ?? []).filter((item) => !/\b(?:short\w*|length|trim\w*|cut|condensed|concise|oldest|earliest|older|earlier)\b/i.test(item.ask));
    }
    // Nobody asked for a short version or named a job to aim at, so nothing the person has done is left out of the first one.
    if (!base && kind === "resume" && (hasFewLines(facts) || (!state.maxPages && !job.jobText.trim() && facts.experience.length + facts.projects.length <= 10))) content = withEverything(content, facts);
    // Asked to show a match, the reply says plainly that only the profile was used.
    if (/\b(?:(?:every|all|each)(?: of)?(?: the)? (?:requirements?|criteri\w+)|(?:strong|perfect|exact) match|selection criteri\w+)\b/i.test(run.instruction)) state.notes.push("I only wrote what your profile supports. Check the advert's requirements against it: anything your profile does not show is missing from the page.");
    // A title asked for under the name is printed when the profile supports it, and said to be left off when it does not.
    const title = job.jobTitle.trim();
    if (kind === "resume" && title && /\b(?:headline|under (?:my |the )?name)\b/i.test(run.instruction) && run.instruction.toLowerCase().includes(title.toLowerCase())) {
      if (supportedTitle(title, facts)) content.headline = title;
      else state.refusedTitle = title;
      if (state.refusedTitle) state.notes.push(`I did not put "${title}" under your name, because your profile does not show you have held that title or done that work.`);
    }
    state.content = applyContacts(content, brief.wants);
    return { step: "design", message: STEP_TEXT.design };
  },

  async design(context) {
    const { state, deps, kind, job, run } = context;
    const brief = state.brief!;
    const base = await loadBase(context);
    const current = state.design ?? base?.design ?? null;
    const repairing = state.feedback.length > 0;
    const exact = brief.simple && base && !repairing ? applyWants(current!, brief.wants, kind) : null;
    // Code could not move the section where it was asked for, so the designer does.
    const stuck = Boolean(exact?.layout && current?.layout && [brief.wants.before, brief.wants.first, brief.wants.last].some((list) => list?.length) && reorder(exact.order, brief.wants).join() !== exact.order.join());
    if (stuck) brief.styleRequest ||= run.instruction;
    const styled = stuck || (!brief.simple && (Boolean(brief.styleRequest) || !base));
    // A page that passed is already in hand, so a repair is only worth making with a fresh idea.
    const keepBest = (): Next => (!bestCandidate(state)?.reviewed && canStill(context, "reviews") ? { step: "review", message: STEP_TEXT.review } : { step: "publish", message: STEP_TEXT.publish });
    const field = `${job.jobTitle} ${run.instruction} ${state.facts!.experience[0]?.role ?? ""}`;
    const safe = () => {
      if (base) return applyWants(withLayout(base.design, kind), brief.wants, kind);
      const ready = startingDesign(kind, state.plain ? "ledger" : suggestSeed(kind, field));
      // The colours and fonts chosen for this request go with it: only the arrangement had failed.
      const { accent, ink, muted, tint, bodyFont, headingFont } = (current ?? ready).params;
      return applyWants({ ...ready, params: { ...ready.params, accent, ink, muted, tint, bodyFont, headingFont } }, brief.wants, kind);
    };
    if (repairing && state.designTries >= DESIGN_ROUNDS) {
      if (bestCandidate(state)) return keepBest();
      const art = Boolean(current?.layout?.shapes.length);
      // The arrangement is worth keeping when only the artwork is in the way.
      state.design = art ? { ...current!, layout: { ...current!.layout!, shapes: [] } } : safe();
      if (art) { state.notes.push("I left out the background artwork, because it kept running behind the text."); state.feedback = []; return { step: "render", message: STEP_TEXT.render }; }
      if (!state.plain) state.notes.push("The design I made for this did not pass the page checks, so I used a simpler one with your colours and fonts.");
      state.plain = true;
    } else if (!styled && !repairing) {
      state.design = applyWants(current!, brief.wants, kind);
    } else {
      const companion = base || repairing ? null : await companionDesign(context);
      const hasPhoto = Boolean(await photoUrl(run.userId));
      const plan = async (second: boolean): Promise<Plan> => {
        await context.spend("modelCalls");
        return designPage(deps, { current, kind, brief: { ...brief, maxPages: state.maxPages }, job, facts: state.facts!, content: state.content!, feedback: state.feedback, companion, second, photo: hasPhoto, signal: context.signal });
      };
      state.designTries += 1;
      try {
        // Two drafts from different models at once cost no more time than one, and the better page is kept. A small change needs only one.
        const plans = await firstTwo(!repairing && (!base || (brief.asks?.length ?? 0) > 1) ? [plan(false), plan(true)] : [plan(repairing && state.designTries % 2 === 0)]);
        [state.design, ...state.queue] = plans.map((item) => item.design) as [Design, ...Design[]];
        state.ready = false;
        state.cannot = [...new Set([...(state.cannot ?? []), ...plans.flatMap((item) => item.cannot)])].slice(0, 4);
        const dropped = plans.flatMap((item) => item.dropped);
        if (dropped.length) console.info(`document design: ${dropped.length} parts of the plan were not used`);
      } catch (error) {
        context.signal.throwIfAborted();
        if (error instanceof Lost) throw error;
        reportFailure("document", error, { step: "design", attempt: true });
        if (repairing && bestCandidate(state)) return keepBest();
        // A reply with a slip in it is not an outage, so a new document asks once more.
        const unreadable = error instanceof SyntaxError || (error as Error)?.name === "ZodError";
        if (unreadable && !repairing && !base && state.designTries < 2) return { step: "design", message: STEP_TEXT.design };
        state.design = safe();
        state.ready = true;
        if (repairing) state.plain = true;
        else if (base && !state.modelFailed) { state.modelFailed = true; state.notes.push("The design service did not answer, so only the parts I could read exactly were applied. Please try again shortly."); }
        else if (!base && brief.asks?.length) state.notes.push(NO_DESIGN);
      }
    }
    // The profile may have changed since these numbers were first printed large.
    if (state.design?.layout && kind === "resume") {
      const gone = verifyStats(state.design.layout, state.facts!);
      if (gone.length) { state.design.layout = completeLayout(state.design.layout, kind, blocksFor(state.content!, state.facts!)); if (base) state.notes.push(`I took out key numbers your profile no longer gives: ${gone.join("; ")}.`); }
    }
    const filling = brief.maxPages !== undefined ? brief.minPages : base?.design.minPages ?? undefined;
    for (const item of [state.design, ...(state.queue ?? [])]) if (item) { if (filling) item.minPages = filling; else delete item.minPages; }
    state.feedback = [];
    // Nothing was understood and no model answered: say so, rather than save an identical version.
    if (base && state.modelFailed && contentHash(base.content) === contentHash(state.content!) && JSON.stringify(state.design) === JSON.stringify(base.design)) {
      return { finish: "failed", reply: "I did not get a usable answer from the design and writing service, so nothing has changed. Please try again shortly." };
    }
    return { step: "render", message: STEP_TEXT.render };
  },

  async render(context) {
    const { state, deps, run } = context;
    const attempt = state.candidates.length + 1;
    const facts = state.facts!;
    // A restarted run may already have printed this page.
    const base = await loadBase(context);
    // A restyle should not spread the same words over more pages than before.
    const usual = base && !state.maxPages && contentHash(base.content) === contentHash(state.content!) ? base.pageCount : undefined;
    const existing = await DocumentVersionModel.findOne({ runId: run._id, attempt }).select("checks engine fit").lean();
    let checks = existing?.checks as CheckReport | undefined;
    let engine = existing?.engine as Rendered["engine"] | undefined;
    let fit = existing?.fit;
    if (!existing) {
      await context.spend("renders");
      let result: Omit<Rendered, "images">;
      const request = { design: state.design!, content: state.content!, facts, maxPages: state.maxPages ?? null, usual, minPages: wantedPages(state), photo: await photoFor(state.design!, run.userId), signal: context.signal };
      try {
        result = await deps.render(request);
      } catch (error) {
        context.signal.throwIfAborted();
        if (error instanceof UndrawableText) return { finish: "failed", reply: cannotPrint(error.characters) };
        if (error instanceof LayoutError && !state.plain) {
          if (state.queue?.length) { state.design = state.queue.shift()!; return { step: "render", message: STEP_TEXT.render }; }
          state.feedback = [`The plan could not be printed. ${error.message}`];
          return { step: "design", message: "Fixing a layout problem" };
        }
        if (!(error instanceof ChromiumUnavailable)) throw error;
        if (await DocumentVersionModel.exists({ documentId: run.documentId, userId: run.userId, status: "published", engine: "designed" })) {
          return { finish: "failed", reply: "The page designer could not start just now, so I left your current version as it is. Please try again in a few minutes." };
        }
        result = await deps.basic(request);
        state.warnings.push("The page designer could not start, so this version uses the basic layout. Your styling request was not applied. Send it again later to get the designed version.");
      }
      checks = result.checks;
      engine = result.engine;
      fit = "fit" in result ? result.fit : undefined;
      try {
        await DocumentVersionModel.create({
          userId: run.userId, documentId: run.documentId, runId: run._id, status: "candidate", attempt, parentId: state.baseId ? new Types.ObjectId(state.baseId) : null, content: state.content, design: state.design, facts, maxPages: state.maxPages ?? null, checks, engine, fit, pageCount: checks.pageCount, pdf: result.pdf,
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }
    const saved = await DocumentVersionModel.findOne({ runId: run._id, attempt }).select("_id").lean();
    const byCode = base?.design.layout && moveSection(base.design.layout, [state.brief?.styleRequest ?? "", ...(state.brief?.asks ?? [])], state.brief?.exact);
    const moved = base?.design.layout && state.design!.layout && !byCode ? strayed(base.design.layout, state.design!.layout, [run.instruction, ...(state.brief?.asks ?? [])].join(". ")) : [];
    const stray = moved.length ? [`These changed sides although nobody asked: ${moved.join(", ")}. Put them back where they were.`] : [];
    state.candidates.push({ id: String(saved!._id), attempt, ready: state.ready, passed: checks!.passed, ...(!checks!.passed && checks!.issues.every((issue) => !issue.blocking || issue.code === "page_count") ? { onlyLong: checks!.pageCount } : {}), blocking: 0, reviewed: false, faults: checks!.issues.filter((issue) => issue.blocking).length, soft: checks!.issues.filter((issue) => !issue.blocking).length, holes: [...checks!.issues.filter((issue) => UNTIDY.has(issue.code)).map((issue) => issue.message), ...stray, ...(usual && checks!.pageCount > usual ? [`This change made the page grow from ${usual === 1 ? "one page" : `${usual} pages`} to ${checks!.pageCount}. The words are the same, so arrange them to fit: put short lists such as skills beside the career rather than below it.`] : [])], ...judge(state, state.design!, base?.design ?? null) });
    if (engine === "basic") return { step: "publish", message: STEP_TEXT.publish };
    if (state.queue?.length) { state.design = state.queue.shift()!; return { step: "render", message: "Printing a second draft" }; }
    const best = bestCandidate(state);
    // Cutting works by estimate. When it took too much, the most useful lines go back in while there is room.
    // One that no longer fits is left behind, because the version that passed is still there.
    if (best && typeof fit === "number" && fit < 3 && state.trims && (state.refills ?? 0) < 2 && state.content!.kind === "resume" && state.content!.omitted.some((item) => item.cut) && canStill(context, "renders", 1)) {
      state.refills = (state.refills ?? 0) + 1;
      state.content = putBack(state.content!, 5);
      return { step: "render", message: "Putting back what there is room for" };
    }
    if (best) {
      await carryOn(context, best);
      if (state.brief!.simple || state.plain) return { step: "publish", message: STEP_TEXT.publish };
      // Code can already see that something asked for is not there, so there is no need to look at the page first.
      const missing = fixable(best);
      if (missing.length && !best.reviewed && state.designTries < DESIGN_ROUNDS - 1 && canStill(context, "renders")) { state.feedback = missing; return { step: "design", message: "Adding what is missing" }; }
      return !best.reviewed && canStill(context, "reviews") ? { step: "review", message: STEP_TEXT.review } : { step: "publish", message: STEP_TEXT.publish };
    }
    // Neither draft passed: carry on with the one that has the least wrong with it.
    const nearest = state.candidates.slice(-2).sort((a, b) => (a.faults ?? 9) - (b.faults ?? 9) || b.attempt - a.attempt)[0];
    if (nearest.attempt !== attempt) checks = await carryOn(context, nearest);
    const blocking = checks!.issues.filter((issue) => issue.blocking);
    const tooLong = blocking.find((issue) => issue.code === "page_count");
    // Small print on a page that is too long comes from squeezing it, so fewer words cure both.
    const squeezed = tooLong && state.content!.kind === "resume" && state.trims < 4;
    const others = blocking.filter((issue) => issue.code !== "page_count" && !(squeezed && (issue.code === "small_text" || issue.code === "small_body")));
    if (!canStill(context, "renders", 1)) return giveUp(context, summarise(blocking.map((issue) => issue.message)));
    if (others.length) {
      state.feedback = others.map((issue) => issue.message);
      return { step: "design", message: "Fixing a layout problem" };
    }
    if (tooLong && state.content!.kind === "resume" && state.trims < 4) {
      const share = tooLong.over ?? 0.15;
      const limit = state.maxPages ?? LIMITS.pages;
      // The page is already at its tightest, so words have to go. `share` is relative to the space allowed.
      state.content = trimContent(state.content!, facts, Math.min(0.7, (share * 1.08) / (1 + share) + 0.02), `${context.job.jobText}\n${context.run.instruction}`);
      state.trims += 1;
      return { step: "render", message: `Fitting it to ${limit === 1 ? "one page" : `${limit} pages`}` };
    }
    if (tooLong && state.content!.kind === "letter" && state.trims < 1) {
      state.trims += 1;
      const shorter = await shortenLetter(context, tooLong.message);
      if (shorter) { state.content = shorter; return { step: "render", message: "Fitting it to one page" }; }
    }
    return giveUp(context, summarise(blocking.map((issue) => issue.message)));
  },

  async review(context) {
    const { state, deps, kind } = context;
    const candidate = bestCandidate(state) ?? state.candidates[state.candidates.length - 1];
    let review: ReviewReport = { status: "unavailable", briefMatch: null, issues: [] };
    try {
      await context.spend("reviews");
      await context.spend("modelCalls");
      const version = await DocumentVersionModel.findById(candidate.id).select("pdf").lean();
      const images = (await pdfToImages(bufferOf(version!.pdf))).slice(0, 2).map((image) => image.png);
      review = await reviewPages(deps, { images, brief: state.brief!, kind, signal: context.signal });
    } catch (error) {
      context.signal.throwIfAborted();
      if (error instanceof Lost) throw error;
    }
    // A model that misreads the paper's colour must not send the design back or warn the person about it.
    if (state.brief?.asks?.some((ask) => /background$/i.test(ask) && checkAsk(ask, state.design!, null)?.ok))
      review.issues = review.issues.filter((issue) => !/background/i.test(`${issue.where} ${issue.fix}`));
    await DocumentVersionModel.updateOne({ _id: candidate.id, status: "candidate" }, { $set: { review } });
    candidate.reviewed = review.status === "reviewed";
    candidate.blocking = review.issues.filter((issue) => issue.severity === "blocking").length;
    if (candidate.reviewed) Object.assign(candidate, judge(state, state.design!, (await loadBase(context))?.design ?? null, review));
    const feedback = [...fixable(candidate), ...review.issues.filter((issue) => issue.severity === "blocking").map((issue) => `${issue.where}: ${issue.fix}`)];
    if (feedback.length && canStill(context, "renders") && canStill(context, "reviews", 1) && state.designTries < DESIGN_ROUNDS) {
      state.feedback = feedback;
      return { step: "design", message: "Improving the design" };
    }
    return { step: "publish", message: STEP_TEXT.publish };
  },

  async publish(context) {
    const { state } = context;
    let best = bestCandidate(state);
    if (!best && (best = longCandidate(state))) {
      const pages = best.onlyLong === 1 ? "one page" : `${best.onlyLong} pages`;
      const wanted = state.maxPages === 1 ? "one" : `${state.maxPages ?? LIMITS.pages}`;
      const note = `I could not fit everything on ${wanted} ${wanted === "one" ? "page" : "pages"}, so this is ${pages}. Ask me to leave out older jobs, or allow more pages.`;
      if (!state.notes.includes(note)) state.notes.push(note);
    }
    if (!best) return giveUp(context, "");
    return publish(context, best);
  },
};

const WORDS_ASKED = /\b(?:shorten|shorter|longer|rewrite|reword|tailor|remove|add|mention|emphasi[sz]e|focus|tone|wording|words?|bullets?|paragraphs?|sentences?|summary|expand|cut|delete|replace|translate|improve)\b/i;

/** Said only when the page that is published is the ready-made one. */
const NO_DESIGN = "The design service did not answer, so this uses a ready-made design. Send your styling request again shortly.";

/** Rounds of design before the best page so far is used. */
const DESIGN_ROUNDS = 3;

/** What of the request this page shows. Code answers what it can know for certain, and the review answers the rest. */
function judge(state: RunState, design: Design, before: Design | null, review?: ReviewReport): Pick<Candidate, "met" | "unmet"> {
  const met: string[] = [];
  const unmet: Unmet[] = [];
  for (const ask of state.brief?.asks ?? []) {
    const known = checkAsk(ask, design, before);
    const seen = review?.asks?.find((item) => item.ask === ask);
    if (known && !known.ok) unmet.push({ ask, why: known.why ?? "", part: false, ...(known.never ? { never: true } : {}) });
    else if (known?.ok || seen?.done === "yes") met.push(ask);
    else if (seen) unmet.push({ ask, why: seen.why, part: seen.done === "partly" });
  }
  // An edit must not quietly undo something asked for before.
  for (const ask of lostAsks(before, design, state.brief?.asks ?? [])) unmet.push({ ask, why: "It was on the last version. Keep it.", part: false, lost: true });
  return { met, unmet };
}

const fixable = (candidate: Candidate): string[] => [...(candidate.holes ?? []), ...(candidate.unmet ?? []).filter((item) => !item.never && !item.part).map((item) => `Asked for and not on the page: ${item.ask}.${item.why ? ` ${item.why}` : ""}`)];

/** Carries on from a page printed earlier in this run. */
async function carryOn(context: Context, candidate: Candidate): Promise<CheckReport> {
  const version = await DocumentVersionModel.findById(candidate.id).select("design content checks").lean();
  context.state.design = version!.design as Design;
  context.state.content = version!.content as ContentDoc;
  return version!.checks as CheckReport;
}

/** The first draft to arrive, and the second if it follows soon. Fails only when both do. */
const SECOND_DRAFT_MS = 20_000;
async function firstTwo<T>(work: Array<Promise<T>>): Promise<T[]> {
  const done: T[] = [];
  const all = Promise.allSettled(work.map((item) => item.then((value) => { done.push(value); })));
  const first = await Promise.any(work).then(() => true, (error: AggregateError) => { throw error.errors.find((item) => item instanceof Lost) ?? error.errors[0]; });
  if (first && work.length > 1) { let timer: NodeJS.Timeout; await Promise.race([all, new Promise((resolve) => { timer = setTimeout(resolve, SECOND_DRAFT_MS); })]).finally(() => clearTimeout(timer)); }
  return [...done];
}

/** The design of the person's other document, when this one should look like it: they said so, or it is a new letter with no look of its own asked for. */
async function companionDesign({ kind, run, state }: Context): Promise<Design | null> {
  const other: DocumentKind = kind === "letter" ? "resume" : "letter";
  const says = new RegExp(`\\b(?:match|same|like|go(?:es)? with|consistent|fit(?:s)? with|based on)\\b[^.]{0,60}\\b(?:${other === "resume" ? "resume|résumé|cv" : "cover letter|letter"})\\b`, "i").test(run.instruction);
  if (!says && (kind === "resume" || state.brief?.asks?.length)) return null;
  const document = await CareerDocumentModel.findOne({ userId: run.userId, kind: other, currentVersionId: { $ne: null } }).sort({ updatedAt: -1 }).select("currentVersionId").lean();
  const version = document && (await DocumentVersionModel.findOne({ _id: document.currentVersionId, userId: run.userId, status: "published" }).select("design").lean());
  return version ? withLayout(version.design as Design, other) : null;
}

function canStill(context: Context, what: "renders" | "reviews", extra = 0): boolean {
  const used = context.run.used ?? { renders: 0, reviews: 0, activeMs: 0 };
  const limit = what === "renders" ? LIMITS.renders : LIMITS.reviews;
  // `used` was read before this step spent its own unit.
  return used[what] + extra < limit && used.activeMs < LIMITS.activeMs - 20_000;
}

const summarise = (messages: string[]) => messages.slice(0, 2).join(" ");

/** Highest first: passed the checks, then the least missing or visibly wrong. An unreviewed later page does not beat a reviewed clean one. */
const longCandidate = (state: Pick<RunState, "candidates">): Candidate | null => state.candidates.filter((item) => item.onlyLong).sort((a, b) => a.onlyLong! - b.onlyLong! || b.attempt - a.attempt)[0] ?? null;

export function bestCandidate(state: Pick<RunState, "candidates">): Candidate | null {
  const cost = (item: Candidate) => item.blocking + (item.holes?.length ?? 0) + (item.unmet ?? []).reduce((sum, part) => sum + (part.never ? 0 : part.part ? 0.5 : 1), 0);
  const passed = state.candidates.filter((item) => item.passed);
  return passed.sort((a, b) => cost(a) - cost(b) || Number(b.reviewed) - Number(a.reviewed) || (a.soft ?? 0) - (b.soft ?? 0) || b.attempt - a.attempt)[0] ?? null;
}

const sentencesIn = (content: ContentDoc) => (content.letter?.paragraphs ?? []).reduce((sum, block) => sum + splitSentences(block.text).length, 0);
/** How long the second draft is still waited for once the first is there and has faults. */
const OTHER_DRAFT_MS = 25_000;

/** Two models write at once. A draft without faults is used as soon as it arrives, otherwise the one with fewer. */
async function cleanerDraft<T>(write: (second: boolean, signal: AbortSignal) => Promise<T>, faults: (draft: T) => number, signal: AbortSignal): Promise<T> {
  const stop = new AbortController();
  const done: Array<{ draft: T; faults: number }> = [];
  let failure: unknown;
  let late: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve) => {
      let open = 2;
      const settle = () => { open -= 1; if (!open || done.some((item) => !item.faults)) resolve(); else if (done.length) late ??= setTimeout(resolve, OTHER_DRAFT_MS); };
      for (const second of [false, true]) write(second, AbortSignal.any([signal, stop.signal])).then((draft) => done.push({ draft, faults: faults(draft) })).catch((error: unknown) => { failure ??= error; }).finally(settle);
    });
  } finally { clearTimeout(late); stop.abort(); }
  if (!done.length) throw failure;
  return done.sort((a, b) => a.faults - b.faults)[0].draft;
}

const advertOf = (job: Job): Advert => ({ text: job.jobText, job: `${job.jobTitle}\n${job.company}` });

async function shortenLetter(context: Context, problem: string): Promise<ContentDoc | null> {
  const { state, deps, job } = context;
  try {
    await context.spend("modelCalls");
    const { content } = await writeContent(deps, { base: state.content!, facts: state.facts!, job, request: `Shorten the letter so it fits one page. ${problem} Keep the strongest evidence.`, creating: false, maxPages: 1, problems: [], signal: context.signal });
    const repaired = repairContent(content, state.facts!, checkContent(content, state.facts!, advertOf(job)), advertOf(job), state.content);
    if (!repaired.content.letter?.paragraphs.length) return null;
    state.notes.push(...repaired.notes);
    return repaired.content;
  } catch (error) {
    context.signal.throwIfAborted();
    if (error instanceof Lost) throw error;
    return null;
  }
}

/** No further progress is possible. Use the best page that passed; otherwise keep what the person already has. */
async function giveUp(context: Context, why: string): Promise<Next> {
  const { state, run } = context;
  if (run.step === "publish") return { finish: "failed", reply: `I could not save this version. ${why} Please try again.`.replace(/\s+/g, " ") };
  if (bestCandidate(state)) return { step: "publish", message: STEP_TEXT.publish };
  const base = await DocumentVersionModel.exists({ documentId: run.documentId, userId: run.userId, status: "published" });
  const limit = state.maxPages;
  // With nothing to fall back on, a sound page that runs long is more use than no page, as long as the reply says so.
  if (!base && longCandidate(state)) return { step: "publish", message: STEP_TEXT.publish };
  return {
    finish: "failed",
    reply: base ? `I could not make this change without spoiling the page, so your current version is unchanged. ${why}`.trim() : `I could not finish the first version. ${why}${limit ? " A higher page limit would help." : ""} Please try again.`.replace(/\s+/g, " "),
  };
}

/** How many pages the person asked to fill, unless a later limit is lower. */
const wantedPages = (state: Pick<RunState, "design" | "maxPages">) => (state.design?.minPages && state.design.minPages <= (state.maxPages ?? 99) ? state.design.minPages : undefined);

export function bufferOf(value: unknown): Buffer {
  if (Buffer.isBuffer(value)) return value;
  const binary = value as { buffer?: Uint8Array; value?(asRaw?: boolean): Uint8Array };
  return Buffer.from(binary?.buffer ?? (value as Uint8Array));
}

/**
 * Turns a draft into the next version. Every write is conditional or repeatable, so a crash between any two of them is finished by the next
 * worker without making a second version.
 */
async function publish(context: Context, best: Candidate): Promise<Next> {
  if (!best.ready) context.state.notes = context.state.notes.filter((note) => note !== NO_DESIGN);
  const { run, state } = context;
  const base = await loadBase(context);
  const draft = await DocumentVersionModel.findOne({ _id: best.id, userId: run.userId }).select("content design facts checks review engine n status maxPages").lean();
  if (!draft) throw new Error("The draft is missing");
  const content = rememberMissingLines(draft.content as ContentDoc, draft.facts as FactSnapshot);
  if (JSON.stringify(content.omitted) !== JSON.stringify((draft.content as ContentDoc).omitted)) await DocumentVersionModel.updateOne({ _id: best.id, status: "candidate" }, { $set: { content } });
  const changes = describeChanges(base, { content, design: draft.design as Design, facts: draft.facts as FactSnapshot, maxPages: draft.maxPages ?? null, pageCount: (draft.checks as CheckReport).pageCount });
  const stored = (draft.review as ReviewReport | null) ?? { status: "skipped" as const, briefMatch: null, issues: [] };
  // Neither the reviewer nor the reply may go on asking for a title that was refused.
  const refused = state.refusedTitle?.toLowerCase();
  const aboutTitle = (text: string) => Boolean(refused) && (text.toLowerCase().includes(refused!) || /\bheadline\b/i.test(text));
  const review: ReviewReport = { ...stored, issues: stored.issues.filter((item) => !aboutTitle(`${item.where} ${item.fix}`)) };
  // Code can count a list, so a model that says one is short when every entry is there is not repeated.
  const full = askedForAll(context.run.instruction).filter((group) => state.facts![group].every((fact) => content[group].some((item) => item.factId === fact.id)));
  const listedInFull = (ask: string) => (full.includes("projects") && /\b(?:publications?|papers?|grants?|projects?)\b/i.test(ask)) || (full.includes("experience") && /\b(?:jobs?|roles?|positions?)\b/i.test(ask));
  const warnings = [...state.warnings];
  const design = draft.design as Design;
  if (draft.engine === "designed" && !base && boldForField(design, `${context.job.jobTitle} ${state.facts!.experience[0]?.role ?? ""}`)) warnings.push("This is a strong look for a formal field, where plain pages are often rated higher. Ask for a quieter version if you are unsure.");
  if (context.kind === "resume" && design.columns === 2 && draft.engine === "designed") warnings.push("Some application systems mix up side by side columns. Auto Apply sends a one-column copy for you. When you apply yourself, use the One-column PDF.");
  if (review.status === "unavailable" || (state.plain && review.status === "skipped")) warnings.push("The page passed its measurements, but the check of how it looks did not run. Give it a quick look yourself.");
  for (const issue of review.issues.filter((item) => item.severity === "blocking").slice(0, 2)) warnings.push(`Still worth a look: ${[issue.where, issue.fix].filter(Boolean).join(". ")}`);
  for (const issue of (draft.checks as CheckReport).issues.filter((item) => !item.blocking && !UNTIDY.has(item.code))) warnings.push(issue.message);
  // The promise that a restyle never changes the words, checked rather than assumed. Lines left out for space are put back before comparing.
  if (base && state.brief?.intent === "style") {
    const whole = (value: ContentDoc) => contentHash({ ...restoreCuts(value), hiddenContacts: [] });
    if (whole(content) !== whole(base.content)) throw new Error("A restyle changed the wording");
  }
  const cuts = content.omitted.filter((item) => item.cut).length;
  const asked = design.minPages && state.brief?.minPages === design.minPages ? design.minPages : 0;
  if ((draft.checks as CheckReport).pageCount < asked) state.notes.push(`You asked for ${asked} pages. Everything in your profile fits on ${(draft.checks as CheckReport).pageCount === 1 ? "one page" : `${(draft.checks as CheckReport).pageCount} pages`}, even with larger text and more space, so I did not pad it. Add more detail to your profile and ask again.`);
  const { reply, note } = composeReply({ creating: !base, kind: context.kind, changes, met: best.met ?? [], unmet: best.unmet ?? [], wording: (state.wording ?? []).filter((item) => !aboutTitle(item.ask) && !listedInFull(item.ask)), cannot: (state.cannot ?? []).filter((item) => !aboutTitle(item)), idea: aboutTitle(design.idea ?? "") ? "" : design.idea ?? "", styled: Boolean(state.brief?.asks?.length), notes: [...leftOut(base ? { content: restoreCuts(base.content), facts: base.facts } : null, content, state.facts!), ...state.notes], cuts, pageCount: (draft.checks as CheckReport).pageCount, maxPages: draft.maxPages ?? null });
  let n = draft.n;
  for (let tries = 0; n === null && tries < 5; tries += 1) {
    const document = await CareerDocumentModel.findOne({ _id: run.documentId, userId: run.userId, activeRunId: run._id }).select("versionCounter").lean();
    if (!document) throw new Lost();
    if (!(await DocumentRunModel.exists({ _id: run._id, owner: context.owner, status: "running" }))) throw new Lost();
    try {
      const published = await DocumentVersionModel.updateOne({ _id: best.id, status: "candidate" }, { $set: { n: document.versionCounter + 1, status: "published", note, changes, warnings, review, omittedLines: listedLines(content, draft.facts as FactSnapshot), factsHash: snapshotHash(draft.facts as FactSnapshot) } });
      n = published.matchedCount ? document.versionCounter + 1 : (await DocumentVersionModel.findById(best.id).select("n").lean())?.n ?? null;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      await CareerDocumentModel.updateOne({ _id: run.documentId, versionCounter: document.versionCounter }, { $inc: { versionCounter: 1 } });
    }
  }
  if (n === null) throw new Error("No version number was free");
  await CareerDocumentModel.updateOne({ _id: run.documentId, userId: run.userId, activeRunId: run._id }, { $set: { currentVersionId: best.id, pageCount: (draft.checks as CheckReport).pageCount }, $max: { versionCounter: n } });
  await pruneVersions(run.documentId, run.userId);
  return { finish: "done", reply, versionId: new Types.ObjectId(best.id), versionN: n };
}

/** Keeps the newest versions, everything pinned, and the current one. */
export async function pruneVersions(documentId: Types.ObjectId, userId: Types.ObjectId) {
  const document = await CareerDocumentModel.findOne({ _id: documentId, userId }).select("currentVersionId").lean();
  const old = await DocumentVersionModel.find({ documentId, userId, status: "published", pinned: { $ne: true }, _id: { $ne: document?.currentVersionId } }).sort({ n: -1 }).skip(LIMITS.keepVersions - 1).select("_id").lean();
  if (old.length) await DocumentVersionModel.deleteMany({ _id: { $in: old.map((item) => item._id) }, userId, pinned: { $ne: true } });
}

/** Not "phD", and not "example Ports Authority". */
const lower = (value: string) => (/^(?:[A-Z][a-z]+\b|A\b)(?! [A-Z])/.test(value) ? value[0].toLowerCase() + value.slice(1) : value).replace(/[.\s]+$/, "");
const sentence = (value: string) => value.trim().replace(/^./, (char) => char.toUpperCase()).replace(/([^.!?])$/, "$1.");

type Outcome = { wording?: WordingGap[]; creating: boolean; kind: DocumentKind; changes: string[]; met: string[]; unmet: Unmet[]; cannot: string[]; idea: string; styled: boolean; notes: string[]; cuts: number; pageCount: number; maxPages: number | null };
/** Says what was done and what was not. A request that was not carried out is never reported as done. */
const cannotPrint = (characters: string[]) => `I cannot print these characters yet: ${characters.slice(0, 8).join(" ")}. My fonts cover Latin, Greek and Cyrillic letters. Write that part in one of those, for example your name in English letters, in Your Profile and try again.`;

const VAGUE = /^(Sections moved|Section order|Details inside|Styling details|Panels and bands|Artwork|Section names restyled|Page margins|Spacing adjusted|Page redesigned)/;

export function composeReply(args: Outcome): { reply: string; note: string } {
  const pages = args.pageCount === 1 ? "one page" : `${args.pageCount} pages`;
  const missing = args.unmet.filter((item) => !item.part && !item.lost);
  const lost = args.unmet.filter((item) => item.lost);
  const partly = args.unmet.filter((item) => item.part);
  // What was asked for and found on the page says more than a list of what differs, so vague differences are left out beside it.
  const exact = args.met.length ? args.changes.filter((item) => !VAGUE.test(item)) : args.changes;
  // "Keep the navy and cream" was true before this change, so it is not news.
  const news = args.creating ? args.met : args.met.filter((item) => !/^(?:keep|maintain|retain|preserve|do not|don't|leave|same|the existing)\b/i.test(item));
  const changed = [...(news.length ? [`On the page now: ${news.map(lower).join("; ")}`] : []), ...exact].slice(0, 5).join(". ");
  const lead = args.creating ? `Your ${args.kind === "letter" ? "cover letter" : "resume"} is ready. It is ${pages}.`
    : !args.changes.length ? `Nothing on the page changed. It is still ${pages}.`
    : missing.length && !args.met.length ? `I changed the page, but not in the way you asked. ${changed}.` : changed ? `Done. ${changed}.` : "Done.";
  // The designer's own description is left out when it promises something the page was found not to show.
  const stems = (value: string) => new Set((value.toLowerCase().match(/\p{L}{4,}/gu) ?? []).map((word) => word.replace(/s$/, "")));
  const promised = [...missing, ...(args.wording ?? [])].some((item) => { const told = stems(args.idea); return [...stems(item.ask)].filter((word) => told.has(word)).length >= 2 || /\b(?:photo|headshot|star)/i.test(item.ask) && /\b(?:photo|headshot|star)/i.test(args.idea); });
  const idea = args.creating && args.idea && !promised ? `The design: ${lower(args.idea)}.` : "";
  const reasons = missing.filter((item) => item.never && item.why).map((item) => item.why);
  const plain = missing.filter((item) => !item.never);
  const words = (value: string) => new Set(value.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  // The designer's own list counts only for things the page was not found to show.
  // Words about how the page is built mean nothing to the person asking.
  const said = args.cannot.map((item) => item.replace(/,? (?:as|because|since) (?:the )?(?:schema|layout|system|engine|renderer|format|JSON|block)\b.*$/i, "")).filter((item) => !/\b(?:schema|JSON|block types?|renderer|graphic elements?)\b/i.test(item) || /photo|chart|bar|star|rating/i.test(item)).filter((item) => !/\b(?:body )?(?:wording|paragraphs?|sentences?|text content)\b/i.test(item)).filter((item) => !/\b(?:may|might|could) (?:need|be|require)|depending on/i.test(item)).filter((item) => { const own = [...words(item)]; return own.length && ![...args.met, ...args.unmet.map((part) => part.ask), ...(args.wording ?? []).map((part) => part.ask)].some((ask) => own.filter((word) => words(ask).has(word)).length >= Math.min(2, own.length)); }).filter((item) => !(reasons.length && /photo|portrait|logo|headshot|\bstars?\b|rating|progress bar/i.test(item))).slice(0, 2);
  const not = [
    plain.length ? `I could not get ${plain.length === 1 ? "this" : "these"} onto the page: ${plain.map((item) => lower(item.ask)).join("; ")}.` : "", ...reasons, partly.length ? `Only partly done: ${partly.map((item) => lower(item.ask)).join("; ")}.` : "", lost.length ? `The page no longer shows: ${lost.map((item) => lower(item.ask)).join("; ")}. Tell me if you want it back.` : "", said.length ? `Not possible here: ${said.map(lower).join("; ")}.` : "",
  ];
  const wording = (args.wording ?? []).slice(0, 5).map((item) => `${item.part ? "Partly done" : "Not done"} in the wording: ${lower(item.ask)}${item.why ? ` (${lower(item.why)})` : ""}.`);
  const tooLong = Boolean(args.maxPages) && args.pageCount > args.maxPages!;
  const cuts = args.cuts ? `${tooLong ? "To shorten it" : `To fit ${args.maxPages === 1 ? "one page" : `${args.maxPages ?? LIMITS.pages} pages`}${args.maxPages ? "" : ", the most I can make,"}`} I left out ${args.cuts === 1 ? "one line" : `${args.cuts} lines`}, oldest first.${args.maxPages ? " They come back if you allow more pages." : ""}` : "";
  return { reply: [lead, idea, ...not, ...wording, cuts, ...new Set(args.notes)].filter(Boolean).map(sentence).join(" "), note: args.creating ? "First version" : args.changes[0] ?? "No visible change" };
}

/** A wish the page already meets. Designing it again would only move other things about. */
export function alreadySo(brief: Brief, design: Design, maxPages: number | null, message: string): boolean {
  if (!brief.asks?.length || (brief.maxPages !== undefined && brief.maxPages !== maxPages)) return false;
  if (Object.values(brief.wants).some((value) => value !== undefined) || /\b(?:more|less|bigger|smaller|wider|narrower|different|instead|still|again|only|full|solid|new)\b/i.test(message)) return false;
  return brief.asks.every((ask) => checkAsk(ask, design, null)?.ok === true);
}

/** What the page says only because the person said so in this message. They may have slipped, and it may not agree with their own profile. */
export function onTheirWord(content: ContentDoc, facts: FactSnapshot, message: string): string[] {
  const profile = allSourceIds(facts).filter((id) => !/^m\d/.test(id)).map((id) => sourceText(facts, id)).join("\n");
  const said = facts.stated.filter((item) => message.toLowerCase().includes(item.text.toLowerCase()));
  const fresh = new Set(allBlocks(content).filter((block) => block.origin !== "verbatim").flatMap((block) => inventedFigures(profile, block.text)));
  return fresh.size ? said.filter((item) => inventedFigures(profile, item.text).some((figure) => fresh.has(figure))).map((item) => item.text) : [];
}

/** "2: move the skills to the right", for each version that can be returned to. */
async function versionList(documentId: Types.ObjectId, userId: Types.ObjectId): Promise<string[]> {
  const [made, runs] = await Promise.all([
    DocumentVersionModel.find({ documentId, userId, status: "published" }).sort({ n: 1 }).select("n note runId").lean(), DocumentRunModel.find({ documentId, userId, versionN: { $ne: null } }).select("instruction versionN").lean(),
  ]);
  const said = new Map(runs.map((item) => [item.versionN, item.instruction]));
  return made.map((item) => `${item.n}: ${(said.get(item.n!) || item.note || "").replace(/\s+/g, " ").slice(0, 160)}`).slice(-30);
}

async function undo(context: Context, to?: number | "first"): Promise<Next> {
  const { run, state } = context;
  if (!state.baseId) return { finish: "done", reply: "There is nothing to undo yet." };
  const current = await DocumentVersionModel.findOne({ _id: state.baseId, userId: run.userId }).select("parentId").lean();
  const chosen = to === undefined ? null : await DocumentVersionModel.findOne({ documentId: run.documentId, userId: run.userId, status: "published", ...(to === "first" ? {} : { n: to }) }).sort({ n: 1 }).lean();
  if (to !== undefined && !chosen) return { finish: "done", reply: `Version ${to} is not kept any more, so nothing has changed. Open the version list to pick another.` };
  if (chosen && String(chosen._id) === state.baseId) return { finish: "done", reply: `You are already on version ${chosen.n}, so nothing has changed.` };
  const target = chosen ?? (current?.parentId ? await DocumentVersionModel.findOne({ _id: current.parentId, documentId: run.documentId, userId: run.userId, status: "published" }).lean() : null);
  if (!target) return { finish: "done", reply: "There is no earlier version to go back to." };
  const restored = await copyVersion({ source: target as never, documentId: run.documentId, userId: run.userId, runId: run._id, note: `Back to version ${target.n}`, parentId: target.parentId ?? null });
  return { finish: "done", reply: `Done. This is version ${target.n} again, saved as version ${restored.n}.`, versionId: restored._id, versionN: restored.n };
}

/** Publishes a copy of an older version as the newest one. History is never rewritten. */
export async function copyVersion(args: { source: DocumentVersion & { _id: Types.ObjectId }; documentId: Types.ObjectId; userId: Types.ObjectId; runId: Types.ObjectId | null; note: string; parentId: Types.ObjectId | null }): Promise<{ _id: Types.ObjectId; n: number }> {
  const { _id: sourceId, plainPdf, ...source } = args.source as DocumentVersion & { _id: Types.ObjectId; createdAt?: Date; __v?: number };
  void plainPdf;
  void sourceId;
  if (args.runId) {
    const done = await DocumentVersionModel.findOne({ runId: args.runId, attempt: 99 }).select("n").lean();
    if (done) { await setCurrent(args.documentId, args.userId, done._id as Types.ObjectId, done.n!, source.pageCount); return { _id: done._id as Types.ObjectId, n: done.n! }; }
  }
  for (let tries = 0; tries < 5; tries += 1) {
    const document = await CareerDocumentModel.findOne({ _id: args.documentId, userId: args.userId }).select("versionCounter").lean();
    if (!document) throw new Error("The document is gone");
    const n = document.versionCounter + 1;
    try {
      const { createdAt, __v, ...fields } = source as typeof source & { createdAt?: Date; __v?: number };
      void createdAt; void __v;
      const made = await DocumentVersionModel.create({ ...fields, pdf: bufferOf(source.pdf), documentId: args.documentId, userId: args.userId, runId: args.runId, attempt: args.runId ? 99 : 0, n, status: "published", pinned: false, note: args.note, changes: [], parentId: args.parentId, omittedLines: listedLines(source.content as ContentDoc, source.facts as FactSnapshot), factsHash: snapshotHash(source.facts as FactSnapshot) });
      await setCurrent(args.documentId, args.userId, made._id as Types.ObjectId, n, source.pageCount);
      await pruneVersions(args.documentId, args.userId);
      return { _id: made._id as Types.ObjectId, n };
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
      await CareerDocumentModel.updateOne({ _id: args.documentId, versionCounter: document.versionCounter }, { $inc: { versionCounter: 1 } });
    }
  }
  throw new Error("No version number was free");
}

async function setCurrent(documentId: Types.ObjectId, userId: Types.ObjectId, versionId: Types.ObjectId, n: number, pageCount: number) {
  await CareerDocumentModel.updateOne({ _id: documentId, userId }, { $set: { currentVersionId: versionId, pageCount }, $max: { versionCounter: n } });
}
