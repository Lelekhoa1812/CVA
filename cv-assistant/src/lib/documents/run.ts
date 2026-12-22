import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { CareerDocumentModel } from "@/lib/models/CareerDocument";
import { DocumentRunModel, type DocumentRun } from "@/lib/models/DocumentRun";
import { DocumentVersionModel, type DocumentVersion } from "@/lib/models/DocumentVersion";
import { UserModel } from "@/lib/models/User";
import { designPage, applyWants, liveDeps, readBrief, reviewPages, wantNotes, writeContent, type AgentDeps, type Job } from "./agent";
import { LayoutError } from "./bind";
import { ChromiumUnavailable } from "./browser";
import { describeChanges, leftOut } from "./changes";
import { acceptStated, applyContacts, plainLetter, rebase, restoreCuts, trimContent } from "./content";
import { buildSnapshot, contentHash, verbatimContent } from "./facts";
import { allBlocks, checkContent, repairContent, type Advert } from "./grounding";
import { pdfToImages } from "./pdf-read";
import { renderDesigned, UndrawableText, type Rendered, type RenderRequest } from "./render";
import { renderBasic } from "./basic-pdf";
import { seedDesign, seedForLook, suggestSeed } from "./templates";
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
const SLOWEST_MS: Record<RunStep, number> = { brief: 45_000, content: 230_000, design: 125_000, render: 75_000, review: 80_000, publish: 20_000 };
const MAX_STEP_STARTS = 3;

type Candidate = { id: string; attempt: number; passed: boolean; blocking: number; reviewed: boolean };
export type RunState = {
  brief?: Brief;
  baseId?: string | null;
  content?: ContentDoc;
  /** The full wording before anything was cut to fit. */
  facts?: FactSnapshot;
  design?: Design;
  maxPages?: number | null;
  notes: string[];
  warnings: string[];
  feedback: string[];
  designTries: number;
  trims: number;
  candidates: Candidate[];
  plain?: boolean;
  modelFailed?: boolean;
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
    { _id: runId, status: "running", $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }] },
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
        if (!(error instanceof BudgetSpent)) console.warn(`document run step ${step} failed: ${error instanceof Error ? `${error.name} ${error.message.slice(0, 160)}` : "unknown"}`);
        next = await giveUp(context, error instanceof BudgetSpent ? "I reached the limit for one request." : "Something went wrong while making the pages.");
      }
      if ("finish" in next) { await finish(run, owner, next); return; }
      const done = { step, text: doneText(step, state), at: new Date() };
      const saved = await DocumentRunModel.findOneAndUpdate({ ...mine, step }, { $set: { step: next.step, state, stepStarts: 0, message: next.message }, $push: { progress: { $each: [done], $slice: -20 } } }, { returnDocument: "after" }).lean();
      if (!saved) return;
      run = saved as unknown as Loaded;
      await deps.onStep?.(step, "saved");
    }
    // Out of time here, not out of budget: let go so the next poll carries on at once.
    await DocumentRunModel.updateOne(mine, { $set: { leaseUntil: null, owner: "" } });
  } catch (error) {
    if (controller.signal.aborted || error instanceof Lost) return;
    console.warn("document run stopped", error instanceof Error ? error.name : "unknown");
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
  await release(run._id, run.documentId, run.userId);
}

/** Frees the document and removes this run's unused drafts. Safe to repeat. */
export async function release(runId: Types.ObjectId, documentId: Types.ObjectId, userId: Types.ObjectId) {
  await DocumentVersionModel.deleteMany({ runId, userId, status: "candidate" });
  await CareerDocumentModel.updateOne({ _id: documentId, userId, activeRunId: runId }, { $set: { activeRunId: null } });
}

// ---------------------------------------------------------------- steps

type Base = Pick<DocumentVersion, "maxPages"> & { _id: Types.ObjectId; content: ContentDoc; design: Design; facts: FactSnapshot };
async function loadBase(context: Context): Promise<Base | null> {
  if (!context.state.baseId) return null;
  return (await DocumentVersionModel.findOne({ _id: context.state.baseId, userId: context.run.userId, status: "published" }).select("content design facts maxPages").lean()) as unknown as Base | null;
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
    if (creating && !facts.experience.length && !facts.projects.length && !facts.education.length && !facts.summary) return { finish: "failed", reply: "Your profile is empty. Add at least one job, project or course in Your Profile, then try again." };
    const history = (await DocumentRunModel.find({ documentId: run.documentId, userId: run.userId, _id: { $ne: run._id } }).sort({ createdAt: -1 }).limit(6).select("instruction").lean()).map((item) => item.instruction).reverse();
    const counted: AgentDeps = { ...deps, complete: async (request) => { await context.spend("modelCalls"); return deps.complete(request); } };
    const brief = await readBrief(counted, { message: run.instruction, kind, creating, history, content: base?.content ?? null, facts, signal: context.signal });
    if (brief.intent === "undo") return undo(context);
    if (brief.intent === "question" && base) return { finish: "done", reply: brief.reply || "I did not change anything." };
    state.brief = brief;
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
    if (base && brief.intent === "style") {
      state.content = applyContacts(content, brief.wants);
      return { step: "design", message: STEP_TEXT.design };
    }
    const rewriting = !base || Boolean(brief.contentRequest);
    if (rewriting) {
      const advert = advertOf(job);
      const request = brief.contentRequest || (base ? "" : run.instruction);
      const previous = base ? content : null;
      let problems: ReturnType<typeof checkContent> = [];
      let draft: ContentDoc | null = null;
      const began = Date.now();
      // A second attempt is worth it only while the service is quick. Otherwise code puts the person's own words back where a check failed.
      for (let attempt = 0; attempt < 2 && (attempt === 0 || Date.now() - began < 45_000); attempt += 1) {
        try {
          await context.spend("modelCalls");
          const written = await writeContent(deps, { base: draft ?? content, facts, job, request, creating: !base, maxPages: state.maxPages ?? null, problems: problems.map((item) => `"${item.text.slice(0, 160)}": ${item.problem}`), signal: context.signal });
          draft = written.content;
          problems = checkContent(draft, facts, advert);
          if (!problems.length) break;
          await context.say("Checking the wording against your profile");
        } catch (error) {
          context.signal.throwIfAborted();
          if (error instanceof Lost) throw error;
          if (error instanceof BudgetSpent) break;
          console.warn("document wording attempt failed", error instanceof Error ? error.name : "unknown");
        }
      }
      if (draft) {
        const repaired = repairContent(draft, facts, problems, advert, previous);
        content = repaired.content.kind === "letter" && !repaired.content.letter?.paragraphs.length ? content : repaired.content;
        state.notes.push(...repaired.notes);
        if (allBlocks(content).some((block) => block.origin !== "verbatim")) {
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
      } else {
        state.modelFailed = true;
        state.notes.push(base ? "The writing service did not answer, so the wording has not changed. Please try again shortly." : "The writing service did not answer, so this uses the wording from your profile. Ask me to improve it when you are ready.");
      }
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
    const styled = !brief.simple && (Boolean(brief.styleRequest) || !base);
    // A page that passed is already in hand, so a repair is only worth making with a fresh idea, not by stripping the styles off.
    const keepBest = (): Next => ({ step: "publish", message: STEP_TEXT.publish });
    if (repairing && state.designTries >= 2 && bestCandidate(state)) return keepBest();
    if (repairing && state.designTries >= 2) {
      // Two model attempts did not pass. Keep the colours and fonts but drop the custom styles; after that, the starting design as it was drawn.
      const start = current ?? seedDesign("harbour");
      state.design = applyWants(state.plain ? { ...seedDesign(start.seed, start.page), order: start.order, columns: start.columns, sidebar: start.sidebar, labels: start.labels } : { ...start, css: "", html: "" }, brief.wants);
      if (!state.plain) state.notes.push("Some of the finer styling did not pass the page checks, so I left it out and kept the colours, fonts and layout.");
      state.plain = true;
    } else if (!styled && !repairing) {
      state.design = applyWants(current!, brief.wants);
    } else {
      try {
        await context.spend("modelCalls");
        state.designTries += 1;
        const result = await designPage(deps, { current, kind, brief: { ...brief, maxPages: state.maxPages }, job, facts: state.facts!, content: state.content!, feedback: state.feedback, signal: context.signal });
        state.design = result.design;
        if (result.dropped.length) console.info(`document design: ${result.dropped.length} styles were not allowed`);
      } catch (error) {
        context.signal.throwIfAborted();
        if (error instanceof Lost) throw error;
        if (repairing && bestCandidate(state)) return keepBest();
        const look = brief.wants.seed ? null : seedForLook(brief.styleRequest);
        const start = look && look !== current?.seed ? { ...seedDesign(look, current?.page), order: current?.order ?? seedDesign(look).order } : current ?? seedDesign(suggestSeed(kind, `${job.jobTitle} ${run.instruction} ${state.facts!.experience[0]?.role ?? ""}`));
        state.design = applyWants(repairing ? { ...start, css: "", html: "" } : start, brief.wants);
        if (repairing) state.plain = true;
        else if (base && !state.modelFailed) { state.modelFailed = true; state.notes.push("The design service did not answer, so only the parts I could read exactly were applied. Please try again shortly."); }
      }
    }
    state.feedback = [];
    // Nothing was understood and no model answered: say so, rather than save an identical version.
    if (base && state.modelFailed && contentHash(base.content) === contentHash(state.content!) && JSON.stringify(state.design) === JSON.stringify(base.design)) {
      return { finish: "failed", reply: "I could not reach the design and writing service, so nothing has changed. Please try again shortly." };
    }
    return { step: "render", message: STEP_TEXT.render };
  },

  async render(context) {
    const { state, deps, run } = context;
    const attempt = state.candidates.length + 1;
    const facts = state.facts!;
    // A restarted run may already have printed this page.
    const existing = await DocumentVersionModel.findOne({ runId: run._id, attempt }).select("checks engine").lean();
    let checks = existing?.checks as CheckReport | undefined;
    let engine = existing?.engine as Rendered["engine"] | undefined;
    if (!existing) {
      await context.spend("renders");
      let result: Omit<Rendered, "images">;
      const request = { design: state.design!, content: state.content!, facts, maxPages: state.maxPages ?? null, signal: context.signal };
      try {
        result = await deps.render(request);
      } catch (error) {
        context.signal.throwIfAborted();
        if (error instanceof UndrawableText) return { finish: "failed", reply: `I cannot print these characters yet: ${error.characters.slice(0, 8).join(" ")}. Remove them from your profile or wording and try again.` };
        if (error instanceof LayoutError && (state.design!.html || state.design!.css)) { state.design = { ...state.design!, html: "", css: "" }; return { step: "render", message: STEP_TEXT.render }; }
        if (!(error instanceof ChromiumUnavailable)) throw error;
        if (await DocumentVersionModel.exists({ documentId: run.documentId, userId: run.userId, status: "published", engine: "designed" })) {
          return { finish: "failed", reply: "The page designer could not start just now, so I left your current version as it is. Please try again in a few minutes." };
        }
        result = await deps.basic(request);
        state.warnings.push("The page designer could not start, so this version uses the basic layout. Your styling request was not applied. Send it again later to get the designed version.");
      }
      checks = result.checks;
      engine = result.engine;
      try {
        await DocumentVersionModel.create({
          userId: run.userId, documentId: run.documentId, runId: run._id, status: "candidate", attempt, parentId: state.baseId ? new Types.ObjectId(state.baseId) : null, content: state.content, design: state.design, facts, maxPages: state.maxPages ?? null, checks, engine, pageCount: checks.pageCount, pdf: result.pdf,
        });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
      }
    }
    const saved = await DocumentVersionModel.findOne({ runId: run._id, attempt }).select("_id").lean();
    state.candidates.push({ id: String(saved!._id), attempt, passed: checks!.passed, blocking: 0, reviewed: false });
    if (engine === "basic") return { step: "publish", message: STEP_TEXT.publish };
    if (checks!.passed) {
      const looksChanged = !state.brief!.simple && !state.plain;
      return looksChanged && canStill(context, "reviews") ? { step: "review", message: STEP_TEXT.review } : { step: "publish", message: STEP_TEXT.publish };
    }
    const blocking = checks!.issues.filter((issue) => issue.blocking);
    const tooLong = blocking.find((issue) => issue.code === "page_count");
    const others = blocking.filter((issue) => issue.code !== "page_count");
    if (!canStill(context, "renders", 1)) return giveUp(context, summarise(blocking.map((issue) => issue.message)));
    if (others.length) {
      state.feedback = others.map((issue) => issue.message);
      return { step: "design", message: "Fixing a layout problem" };
    }
    if (tooLong && state.content!.kind === "resume" && state.trims < 4) {
      const share = tooLong.over ?? 0.15;
      const limit = state.maxPages ?? LIMITS.pages;
      // The page is already at its tightest, so words have to go. `share` is relative to the space allowed.
      state.content = trimContent(state.content!, facts, Math.min(0.7, (share * 1.08) / (1 + share) + 0.02), context.job.jobText);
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
    const candidate = state.candidates[state.candidates.length - 1];
    let review: ReviewReport = { status: "unavailable", briefMatch: null, issues: [] };
    try {
      await context.spend("reviews");
      await context.spend("modelCalls");
      const version = await DocumentVersionModel.findById(candidate.id).select("pdf").lean();
      const images = (await pdfToImages(bufferOf(version!.pdf))).slice(0, 3).map((image) => image.png);
      review = await reviewPages(deps, { images, brief: state.brief!, kind, signal: context.signal });
    } catch (error) {
      context.signal.throwIfAborted();
      if (error instanceof Lost) throw error;
    }
    await DocumentVersionModel.updateOne({ _id: candidate.id, status: "candidate" }, { $set: { review } });
    candidate.reviewed = review.status === "reviewed";
    candidate.blocking = review.issues.filter((issue) => issue.severity === "blocking").length + (review.briefMatch !== null && review.briefMatch < 1 ? 1 : 0);
    if (candidate.blocking && canStill(context, "renders") && canStill(context, "reviews", 1) && state.designTries < 3) {
      state.feedback = review.issues.filter((issue) => issue.severity === "blocking").map((issue) => `${issue.where}: ${issue.fix}`);
      if (!state.feedback.length) state.feedback = ["The page does not show what was asked for. Make the requested look plainly visible."];
      return { step: "design", message: "Improving the design" };
    }
    return { step: "publish", message: STEP_TEXT.publish };
  },

  async publish(context) {
    const best = bestCandidate(context.state);
    if (!best) return giveUp(context, "");
    return publish(context, best);
  },
};

function canStill(context: Context, what: "renders" | "reviews", extra = 0): boolean {
  const used = context.run.used ?? { renders: 0, reviews: 0, activeMs: 0 };
  const limit = what === "renders" ? LIMITS.renders : LIMITS.reviews;
  // `used` was read before this step spent its own unit.
  return used[what] + extra < limit && used.activeMs < LIMITS.activeMs - 20_000;
}

const summarise = (messages: string[]) => messages.slice(0, 2).join(" ");

/** Highest first: passed the checks, then fewest visible faults. An unreviewed later page does not beat a reviewed clean one. */
export function bestCandidate(state: Pick<RunState, "candidates">): Candidate | null {
  const passed = state.candidates.filter((item) => item.passed);
  return passed.sort((a, b) => a.blocking - b.blocking || Number(b.reviewed) - Number(a.reviewed) || b.attempt - a.attempt)[0] ?? null;
}

const advertOf = (job: Job): Advert => ({ text: job.jobText, job: `${job.jobTitle}\n${job.company}` });

async function shortenLetter(context: Context, problem: string): Promise<ContentDoc | null> {
  const { state, deps, job } = context;
  try {
    await context.spend("modelCalls");
    const { content } = await writeContent(deps, { base: state.content!, facts: state.facts!, job, request: `Shorten the letter so it fits one page. ${problem} Keep the strongest evidence.`, creating: false, maxPages: 1, problems: [], signal: context.signal });
    const repaired = repairContent(content, state.facts!, checkContent(content, state.facts!, advertOf(job)), advertOf(job), state.content);
    return repaired.content.letter?.paragraphs.length ? repaired.content : null;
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
  return {
    finish: "failed",
    reply: base ? `I could not make this change without spoiling the page, so your current version is unchanged. ${why}`.trim() : `I could not finish the first version. ${why}${limit ? " A higher page limit would help." : ""} Please try again.`.replace(/\s+/g, " "),
  };
}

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
  const { run, state } = context;
  const base = await loadBase(context);
  const draft = await DocumentVersionModel.findOne({ _id: best.id, userId: run.userId }).select("content design facts checks review engine n status maxPages").lean();
  if (!draft) throw new Error("The draft is missing");
  const content = draft.content as ContentDoc;
  const changes = describeChanges(base, { content, design: draft.design as Design, facts: draft.facts as FactSnapshot, maxPages: draft.maxPages ?? null, pageCount: (draft.checks as CheckReport).pageCount });
  const review = (draft.review as ReviewReport | null) ?? { status: "skipped", briefMatch: null, issues: [] };
  const warnings = [...state.warnings];
  const design = draft.design as Design;
  if (context.kind === "resume" && design.columns === 2 && draft.engine === "designed") warnings.push("Two columns: some application systems read across the page and mix the columns up. Use a one column version when you apply online.");
  if (review.status === "unavailable") warnings.push("The page passed its measurements, but the check of how it looks did not run. Give it a quick look yourself.");
  for (const issue of review.issues.filter((item) => item.severity === "blocking").slice(0, 2)) warnings.push(`Still worth a look: ${[issue.where, issue.fix].filter(Boolean).join(". ")}`);
  for (const issue of (draft.checks as CheckReport).issues.filter((item) => !item.blocking)) warnings.push(issue.message);
  // The promise that a restyle never changes the words, checked rather than assumed. Lines left out for space are put back before comparing.
  if (base && state.brief?.intent === "style") {
    const whole = (value: ContentDoc) => contentHash({ ...restoreCuts(value), hiddenContacts: [] });
    if (whole(content) !== whole(base.content)) throw new Error("A restyle changed the wording");
  }
  const cuts = content.omitted.filter((item) => item.cut).length;
  const { reply, note } = composeReply({ creating: !base, kind: context.kind, changes, notes: [...leftOut(base ? { content: restoreCuts(base.content), facts: base.facts } : null, content, state.facts!), ...state.notes], cuts, pageCount: (draft.checks as CheckReport).pageCount, maxPages: draft.maxPages ?? null });
  let n = draft.n;
  for (let tries = 0; n === null && tries < 5; tries += 1) {
    const document = await CareerDocumentModel.findOne({ _id: run.documentId, userId: run.userId, activeRunId: run._id }).select("versionCounter").lean();
    if (!document) throw new Lost();
    if (!(await DocumentRunModel.exists({ _id: run._id, owner: context.owner, status: "running" }))) throw new Lost();
    try {
      const published = await DocumentVersionModel.updateOne({ _id: best.id, status: "candidate" }, { $set: { n: document.versionCounter + 1, status: "published", note, changes, warnings, review } });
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

function composeReply(args: { creating: boolean; kind: DocumentKind; changes: string[]; notes: string[]; cuts: number; pageCount: number; maxPages: number | null }): { reply: string; note: string } {
  const pages = args.pageCount === 1 ? "one page" : `${args.pageCount} pages`;
  const lead = args.creating ? `Your ${args.kind === "letter" ? "cover letter" : "resume"} is ready. It is ${pages}.` : args.changes.length ? `Done. ${args.changes.slice(0, 5).join(". ")}.` : `Done. Nothing needed to change; it is ${pages}.`;
  const cuts = args.cuts ? `To fit ${args.maxPages === 1 ? "one page" : `${args.maxPages ?? LIMITS.pages} pages`}${args.maxPages ? "" : ", the most I can make,"} I left out ${args.cuts === 1 ? "one line" : `${args.cuts} lines`}, oldest first.${args.maxPages ? " They come back if you allow more pages." : ""}` : "";
  return { reply: [lead, cuts, ...new Set(args.notes)].filter(Boolean).join(" "), note: args.creating ? "First version" : args.changes[0] ?? "No visible change" };
}

async function undo(context: Context): Promise<Next> {
  const { run, state } = context;
  if (!state.baseId) return { finish: "done", reply: "There is nothing to undo yet." };
  const current = await DocumentVersionModel.findOne({ _id: state.baseId, userId: run.userId }).select("parentId").lean();
  const target = current?.parentId ? await DocumentVersionModel.findOne({ _id: current.parentId, documentId: run.documentId, userId: run.userId, status: "published" }).lean() : null;
  if (!target) return { finish: "done", reply: "There is no earlier version to go back to." };
  const restored = await copyVersion({ source: target as never, documentId: run.documentId, userId: run.userId, runId: run._id, note: `Back to version ${target.n}`, parentId: target.parentId ?? null });
  return { finish: "done", reply: `Done. This is version ${target.n} again, saved as version ${restored.n}.`, versionId: restored._id, versionN: restored.n };
}

/** Publishes a copy of an older version as the newest one. History is never rewritten. */
export async function copyVersion(args: { source: DocumentVersion & { _id: Types.ObjectId }; documentId: Types.ObjectId; userId: Types.ObjectId; runId: Types.ObjectId | null; note: string; parentId: Types.ObjectId | null }): Promise<{ _id: Types.ObjectId; n: number }> {
  const { _id: sourceId, ...source } = args.source as DocumentVersion & { _id: Types.ObjectId; createdAt?: Date; __v?: number };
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
      const made = await DocumentVersionModel.create({ ...fields, pdf: bufferOf(source.pdf), documentId: args.documentId, userId: args.userId, runId: args.runId, attempt: args.runId ? 99 : 0, n, status: "published", pinned: false, note: args.note, changes: [], parentId: args.parentId });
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
