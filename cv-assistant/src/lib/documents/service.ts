import { ChromiumUnavailable } from "./browser";
import { renderBasic } from "./basic-pdf";
import { buildDocx } from "./docx";
import { readPdf } from "./pdf-read";
import { photoFor } from "./photo";
import { plainCopy } from "./plain";
import { readerView, type ReaderView } from "./reader";
import { renderDesigned, UndrawableText } from "./render";
import { applyEdits, editableParts, namesAMissingLine, placeParts, type PlacedPart, type WordEdit } from "./words";
import { Types, isValidObjectId } from "mongoose";
import { z } from "zod";
import { connectToDatabase } from "@/lib/db";
import { CareerDocumentModel } from "@/lib/models/CareerDocument";
import { DocumentRunModel } from "@/lib/models/DocumentRun";
import { DocumentVersionModel } from "@/lib/models/DocumentVersion";
import { JobLeadModel } from "@/lib/models/JobLead";
import { UserModel } from "@/lib/models/User";
import { describeChanges } from "./changes";
import { listedLines, type ListedLine } from "./listed";
import { buildSnapshot, snapshotHash } from "./facts";
import { bufferOf, copyVersion, release, MAX_CLAIMS } from "./run";
import { DOCUMENT_KINDS, LIMITS, type ContentDoc, type Design, type DocumentDetail, type DocumentKind, type DocumentSummary, type FactSnapshot, type RenderEngine, type ReviewReport, type RunStatus, type RunStep, type TurnView, type VersionSummary } from "./types";

// Every query here includes userId, so a guessed id returns "not found" and never another person's document.

export class DocumentError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const notFound = () => new DocumentError(404, "Document not found.");
const oid = (value: string) => { if (!isValidObjectId(value) || value.length !== 24) throw notFound(); return new Types.ObjectId(value); };

const text = (max: number) => z.string().trim().max(max);
export const createSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS), title: text(LIMITS.titleChars).optional(), instruction: text(LIMITS.instructionChars).optional(), jobText: text(LIMITS.jobTextChars).optional(), jobTitle: text(200).optional(), company: text(200).optional(), leadId: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
}).strict();
export const messageSchema = z.object({ instruction: text(LIMITS.instructionChars).min(1) }).strict();
export const renameSchema = z.object({ title: text(LIMITS.titleChars).min(1) }).strict();
export const pinSchema = z.object({ pinned: z.boolean() }).strict();

export async function createDocument(userId: string, input: z.infer<typeof createSchema>): Promise<{ id: string; runId: string }> {
  await connectToDatabase();
  const owner = oid(userId);
  if ((await CareerDocumentModel.countDocuments({ userId: owner })) >= LIMITS.documentsPerUser) throw new DocumentError(409, `You have ${LIMITS.documentsPerUser} documents, which is the most we keep. Delete one you no longer need.`);
  let { jobText = "", jobTitle = "", company = "" } = input;
  if (input.leadId) {
    const lead = await JobLeadModel.findOne({ _id: oid(input.leadId), userId: owner }).select("title company canonicalJobDescription snippet").lean();
    if (!lead) throw new DocumentError(404, "That job is no longer in your list.");
    jobTitle ||= lead.title;
    company ||= lead.company;
    jobText ||= (lead.canonicalJobDescription || lead.snippet || "").slice(0, LIMITS.jobTextChars);
  }
  const noun = input.kind === "letter" ? "Cover letter" : "Resume";
  const title = input.title || [noun, [jobTitle, company].filter(Boolean).join(", ")].filter(Boolean).join(": ").slice(0, LIMITS.titleChars);
  const instruction = input.instruction || (input.kind === "letter" ? "Write a cover letter." : jobText || jobTitle ? "Make a resume for this job." : "Make my resume.");
  const runId = new Types.ObjectId();
  const document = await CareerDocumentModel.create({ userId: owner, kind: input.kind, title, leadId: input.leadId ? oid(input.leadId) : null, jobTitle, company, jobText, activeRunId: runId });
  try {
    await DocumentRunModel.create({ _id: runId, userId: owner, documentId: document._id, instruction });
  } catch (error) {
    await CareerDocumentModel.deleteOne({ _id: document._id, userId: owner });
    throw error;
  }
  return { id: String(document._id), runId: String(runId) };
}

/** Starts a turn. A document works on one message at a time. */
export async function startTurn(userId: string, documentId: string, instruction: string): Promise<{ runId: string }> {
  await connectToDatabase();
  const where = { _id: oid(documentId), userId: oid(userId) };
  await settle(where._id, where.userId);
  const runId = new Types.ObjectId();
  const claimed = await CareerDocumentModel.updateOne({ ...where, activeRunId: null }, { $set: { activeRunId: runId } });
  if (!claimed.matchedCount) {
    if (await CareerDocumentModel.exists(where)) throw new DocumentError(409, "I am still working on your last message. Wait for it to finish, or cancel it.");
    throw notFound();
  }
  try {
    await DocumentRunModel.create({ _id: runId, userId: where.userId, documentId: where._id, instruction });
  } catch (error) {
    await CareerDocumentModel.updateOne({ ...where, activeRunId: runId }, { $set: { activeRunId: null } });
    throw error;
  }
  return { runId: String(runId) };
}

/** Frees a document whose run ended, or was never saved, without letting go of it. */
async function settle(documentId: Types.ObjectId, userId: Types.ObjectId) {
  const document = await CareerDocumentModel.findOne({ _id: documentId, userId, activeRunId: { $ne: null } }).select("activeRunId updatedAt").lean();
  if (!document?.activeRunId) return;
  const run = await DocumentRunModel.findOne({ _id: document.activeRunId, userId }).select("status").lean();
  const orphan = !run && Date.now() - new Date((document as unknown as { updatedAt: Date }).updatedAt).getTime() > 30_000;
  if (orphan || (run && run.status !== "running")) await release(document.activeRunId, documentId, userId);
}

const iso = (value: unknown) => new Date(value as string | Date).toISOString();
type RunRow = { _id: unknown; instruction: string; status: string; step: string; message: string; reply: string; versionId?: unknown; versionN?: number | null; createdAt?: Date; progress: Array<{ step?: string | null; text?: string | null }>; leaseUntil?: Date | null };
const RUN_FIELDS = "instruction status step message reply versionId versionN createdAt progress leaseUntil";
const turnView = (run: RunRow): TurnView => ({
  id: String(run._id), instruction: run.instruction, status: run.status as RunStatus, step: run.step as RunStep, message: run.message, reply: run.reply, versionId: run.versionId ? String(run.versionId) : null, versionN: run.versionN ?? null, createdAt: iso(run.createdAt),
  progress: run.progress.map((item) => ({ step: item.step as RunStep, text: item.text ?? "" })),
});
/** True when nobody holds the run, so this request should pick it up. */
const idle = (run: Pick<RunRow, "status" | "leaseUntil">) => run.status === "running" && (!run.leaseUntil || new Date(run.leaseUntil).getTime() < Date.now());

export async function getRun(userId: string, documentId: string, runId: string): Promise<{ turn: TurnView; resume: boolean }> {
  await connectToDatabase();
  const run = (await DocumentRunModel.findOne({ _id: oid(runId), documentId: oid(documentId), userId: oid(userId) }).select(RUN_FIELDS).lean()) as unknown as RunRow | null;
  if (!run) throw notFound();
  return { turn: turnView(run), resume: idle(run) };
}

export async function cancelRun(userId: string, documentId: string, runId: string): Promise<TurnView> {
  await connectToDatabase();
  const where = { _id: oid(runId), documentId: oid(documentId), userId: oid(userId) };
  // Once saving has begun it finishes, so a cancelled run can never leave a half-saved version.
  const cancelled = await DocumentRunModel.updateOne({ ...where, status: "running", step: { $ne: "publish" } }, { $set: { status: "cancelled", state: null, message: "", reply: "Cancelled. Nothing was changed.", leaseUntil: null, finishedAt: new Date() } });
  if (cancelled.matchedCount) await release(where._id, where.documentId, where.userId);
  return (await getRun(userId, documentId, runId)).turn;
}

type DocRow = { _id: unknown; kind: string; title: string; jobTitle: string; company: string; leadId?: unknown; currentVersionId?: unknown; pageCount: number; versionCounter: number; activeRunId?: unknown; updatedAt?: Date };
const DOC_FIELDS = "kind title jobTitle company leadId currentVersionId pageCount versionCounter activeRunId updatedAt";
const summary = (row: DocRow): DocumentSummary => ({
  id: String(row._id), kind: row.kind as DocumentKind, title: row.title, jobTitle: row.jobTitle, company: row.company, leadId: row.leadId ? String(row.leadId) : null, currentVersionId: row.currentVersionId ? String(row.currentVersionId) : null, pageCount: row.pageCount, versionN: row.versionCounter || null, busy: Boolean(row.activeRunId), updatedAt: iso(row.updatedAt),
});

export async function listDocuments(userId: string, leadId?: string): Promise<DocumentSummary[]> {
  await connectToDatabase();
  const where = leadId ? { userId: oid(userId), leadId: oid(leadId) } : { userId: oid(userId) };
  const rows = await CareerDocumentModel.find(where).sort({ updatedAt: -1 }).limit(LIMITS.documentsPerUser).select(DOC_FIELDS).lean();
  return (rows as unknown as DocRow[]).map(summary);
}

type VersionRow = { _id: unknown; n?: number | null; note: string; changes: string[]; warnings: string[]; pageCount: number; pinned: boolean; engine: string; review?: ReviewReport | null; design?: { columns?: 1 | 2 }; omittedLines?: ListedLine[]; createdAt?: Date };
const versionView = (row: VersionRow, omitted: ListedLine[]): VersionSummary => ({
  id: String(row._id), n: row.n ?? 0, note: row.note, changes: row.changes, warnings: row.warnings, pageCount: row.pageCount, pinned: row.pinned, engine: row.engine as RenderEngine, reviewStatus: row.review?.status ?? "skipped", columns: row.design?.columns ?? 1, createdAt: iso(row.createdAt), omitted,
});
/** Only what the version list shows. Content and facts are not read here, so a list costs the same however large the versions are. */
const VERSION_LIST_FIELDS = "n note changes warnings pageCount pinned engine review.status design.columns omittedLines factsHash createdAt";

/** The lines each version lists as left out. A version saved before those lines were stored is read in full, once, to work them out. */
async function omittedFor(rows: VersionRow[], userId: Types.ObjectId): Promise<Map<string, ListedLine[]>> {
  const omitted = new Map<string, ListedLine[]>();
  for (const row of rows) if (row.omittedLines !== undefined) omitted.set(String(row._id), row.omittedLines);
  const legacy = rows.filter((row) => row.omittedLines === undefined).map((row) => row._id);
  if (legacy.length) {
    const full = await DocumentVersionModel.find({ _id: { $in: legacy }, userId }).select("content facts").lean();
    for (const item of full) omitted.set(String(item._id), listedLines(item.content as ContentDoc, item.facts as FactSnapshot));
  }
  return omitted;
}

/** The fingerprint of the facts a version was made from. Read in full only for a version saved before it was stored. */
async function factsFingerprint(version: { _id: unknown; factsHash?: string | null }, userId: Types.ObjectId): Promise<string | null> {
  if (version.factsHash) return version.factsHash;
  const full = await DocumentVersionModel.findOne({ _id: version._id, userId }).select("facts").lean();
  return full?.facts ? snapshotHash(full.facts as FactSnapshot) : null;
}

export async function getDocument(userId: string, documentId: string): Promise<{ document: DocumentDetail; resumeRunId: string | null }> {
  await connectToDatabase();
  const where = { _id: oid(documentId), userId: oid(userId) };
  await settle(where._id, where.userId);
  const row = (await CareerDocumentModel.findOne(where).select(DOC_FIELDS).lean()) as unknown as DocRow | null;
  if (!row) throw notFound();
  const [versions, runs, current, user] = await Promise.all([
    DocumentVersionModel.find({ documentId: where._id, userId: where.userId, status: "published" }).sort({ n: -1 }).limit(80).select(VERSION_LIST_FIELDS).lean(),
    DocumentRunModel.find({ documentId: where._id, userId: where.userId }).sort({ createdAt: -1 }).limit(40).select(RUN_FIELDS).lean(),
    row.currentVersionId ? DocumentVersionModel.findOne({ _id: row.currentVersionId, userId: where.userId }).select("factsHash").lean() : null,
    UserModel.findById(where.userId).select("profile").lean(),
  ]);
  const rows = versions as unknown as VersionRow[];
  // Versions saved before the stored fields existed are the only ones whose content and facts are read.
  const omitted = await omittedFor(rows, where.userId);
  const active = (runs as unknown as RunRow[]).find((run) => run.status === "running");
  const currentHash = current ? await factsFingerprint(current as { _id: unknown; factsHash?: string | null }, where.userId) : null;
  return {
    document: {
      ...summary(row), versions: rows.map((item) => versionView(item, omitted.get(String(item._id)) ?? [])), turns: (runs as unknown as RunRow[]).map(turnView).reverse(),
      profileChanged: Boolean(currentHash && currentHash !== snapshotHash(buildSnapshot(user?.profile))),
    },
    resumeRunId: active && idle(active) ? String(active._id) : null,
  };
}

/** Runs of this account that stopped part way and that nobody holds. */
export async function stoppedRuns(userId: string): Promise<string[]> {
  await connectToDatabase();
  const rows = await DocumentRunModel.find({ userId: oid(userId), status: "running", claims: { $not: { $gte: MAX_CLAIMS } }, $or: [{ leaseUntil: null }, { leaseUntil: { $lt: new Date() } }] }).select("_id").limit(3).lean();
  return rows.map((row) => String(row._id));
}

export async function renameDocument(userId: string, documentId: string, title: string): Promise<DocumentSummary> {
  await connectToDatabase();
  const row = await CareerDocumentModel.findOneAndUpdate({ _id: oid(documentId), userId: oid(userId) }, { $set: { title } }, { returnDocument: "after" }).select(DOC_FIELDS).lean();
  if (!row) throw notFound();
  return summary(row as unknown as DocRow);
}

export async function deleteDocument(userId: string, documentId: string): Promise<void> {
  await connectToDatabase();
  const where = { documentId: oid(documentId), userId: oid(userId) };
  const document = await CareerDocumentModel.findOne({ _id: where.documentId, userId: where.userId }).select("_id").lean();
  if (!document) throw notFound();
  // Runs go first, so a worker loses its claim before its files disappear. The document goes last, so an interrupted delete can be repeated.
  await DocumentRunModel.deleteMany(where);
  await DocumentVersionModel.deleteMany(where);
  await CareerDocumentModel.deleteOne({ _id: where.documentId, userId: where.userId });
}

export async function duplicateDocument(userId: string, documentId: string): Promise<{ id: string }> {
  await connectToDatabase();
  const where = { _id: oid(documentId), userId: oid(userId) };
  const source = await CareerDocumentModel.findOne(where).lean();
  if (!source) throw notFound();
  if (!source.currentVersionId) throw new DocumentError(409, "This document has no finished version to copy yet.");
  if ((await CareerDocumentModel.countDocuments({ userId: where.userId })) >= LIMITS.documentsPerUser) throw new DocumentError(409, `You have ${LIMITS.documentsPerUser} documents, which is the most we keep. Delete one you no longer need.`);
  const version = await DocumentVersionModel.findOne({ _id: source.currentVersionId, userId: where.userId }).lean();
  if (!version) throw notFound();
  const copy = await CareerDocumentModel.create({ userId: where.userId, kind: source.kind, title: `${source.title.slice(0, LIMITS.titleChars - 7)} (copy)`, leadId: source.leadId, jobTitle: source.jobTitle, company: source.company, jobText: source.jobText });
  await copyVersion({ source: version as never, documentId: copy._id as Types.ObjectId, userId: where.userId, runId: null, note: `Copied from ${source.title}`.slice(0, 160), parentId: null });
  return { id: String(copy._id) };
}

/** Makes an older version the current one by saving a copy of it as the newest. */
export async function restoreVersion(userId: string, documentId: string, versionId: string): Promise<{ versionId: string; n: number }> {
  await connectToDatabase();
  const where = { _id: oid(documentId), userId: oid(userId) };
  await settle(where._id, where.userId);
  const version = await DocumentVersionModel.findOne({ _id: oid(versionId), documentId: where._id, userId: where.userId, status: "published" }).lean();
  if (!version) throw new DocumentError(404, "Version not found.");
  const lock = new Types.ObjectId();
  const claimed = await CareerDocumentModel.findOneAndUpdate({ ...where, activeRunId: null }, { $set: { activeRunId: lock } }).select("currentVersionId").lean();
  if (!claimed) throw new DocumentError(409, "Wait for the current change to finish, or cancel it, before going back to an older version.");
  try {
    if (String(claimed.currentVersionId) === String(version._id)) return { versionId: String(version._id), n: version.n ?? 0 };
    const made = await copyVersion({ source: version as never, documentId: where._id, userId: where.userId, runId: null, note: `Back to version ${version.n}`, parentId: claimed.currentVersionId ?? null });
    return { versionId: String(made._id), n: made.n };
  } finally {
    await CareerDocumentModel.updateOne({ ...where, activeRunId: lock }, { $set: { activeRunId: null } });
  }
}

async function published(userId: string, documentId: string, versionId: string) {
  await connectToDatabase();
  const version = await DocumentVersionModel.findOne({ _id: oid(versionId), documentId: oid(documentId), userId: oid(userId), status: "published" }).lean();
  if (!version) throw new DocumentError(404, "Version not found.");
  return { version, content: version.content as ContentDoc, facts: version.facts as FactSnapshot, design: version.design as Design };
}

/** Every line that can be changed by hand, with where it sits on the pages. */
export async function getWords(userId: string, documentId: string, versionId: string): Promise<{ parts: PlacedPart[] }> {
  const { version, content, facts } = await published(userId, documentId, versionId);
  return { parts: placeParts(editableParts(content, facts), await readPdf(bufferOf(version.pdf))) };
}

export const wordsSchema = z.object({ edits: z.array(z.object({ id: z.string().max(40), text: z.string().max(2_000) }).strict()).min(1).max(200) }).strict();
/** Prints the person's own wording in the same design and saves it as the next version. No model is asked, and nothing else on the page changes. */
export async function editWords(userId: string, documentId: string, versionId: string, edits: WordEdit[], render = renderDesigned): Promise<{ versionId: string; n: number }> {
  const where = { _id: oid(documentId), userId: oid(userId) };
  const { version, content, facts, design } = await published(userId, documentId, versionId);
  if (namesAMissingLine(content, facts, edits)) throw new DocumentError(409, "One of those lines is no longer on this page. Reload the page and try again.");
  const edited = applyEdits(content, facts, edits);
  if (!edited) return { versionId: String(version._id), n: version.n ?? 0 };
  if (!whatIsLeft(edited.content)) throw new DocumentError(422, "The letter needs at least one paragraph.");
  await settle(where._id, where.userId);
  const lock = new Types.ObjectId();
  const claimed = await CareerDocumentModel.findOneAndUpdate({ ...where, activeRunId: null }, { $set: { activeRunId: lock } }).select("currentVersionId").lean();
  if (!claimed) throw new DocumentError(409, "Wait for the current change to finish, or cancel it, before changing words.");
  try {
    if (String(claimed.currentVersionId) !== String(version._id)) throw new DocumentError(409, "There is a newer version now. Open it, then change its words.");
    const request = { design, content: edited.content, facts: edited.facts, usual: version.pageCount, photo: await photoFor(design, where.userId) };
    const warnings: string[] = [];
    let result;
    let maxPages = version.maxPages ?? null;
    try {
      result = version.engine === "basic" ? await renderBasic(request) : await render({ ...request, maxPages });
      const over = result.checks.issues.filter((issue) => issue.blocking);
      // Their words count for more than the page limit, so the page grows and says so.
      if (version.engine !== "basic" && over.length && over.every((issue) => issue.code === "page_count")) {
        maxPages = null;
        result = await render({ ...request, maxPages: content.kind === "letter" ? 2 : null });
        warnings.push(`Your changes no longer fit ${version.maxPages && version.maxPages > 1 ? `${version.maxPages} pages` : "one page"}. Shorten a line, or ask for a tighter layout.`);
      }
    } catch (error) {
      if (error instanceof UndrawableText) throw new DocumentError(422, `These characters cannot be printed yet: ${error.characters.slice(0, 8).join(" ")}. Take them out and try again.`);
      if (error instanceof ChromiumUnavailable) throw new DocumentError(503, "The page printer could not start. Your changes are still here, so please try again in a minute.");
      throw error;
    }
    // The basic layout can leave things off; a hand edit says so too.
    warnings.push(...result.checks.issues.filter((issue) => issue.code === "cut").map((issue) => issue.message));
    const wrong = result.checks.issues.find((issue) => issue.blocking);
    if (wrong) throw new DocumentError(422, `That wording does not fit this design. ${wrong.message}`);
    const made = await copyVersion({
      source: { ...version, content: edited.content, facts: edited.facts, maxPages, checks: result.checks, engine: result.engine, pageCount: result.checks.pageCount, pdf: result.pdf, review: { status: "skipped", briefMatch: null, issues: [] }, warnings } as never,
      documentId: where._id, userId: where.userId, runId: null, note: edited.changed === 1 ? "One line changed by hand" : `${edited.changed} lines changed by hand`, parentId: version._id as Types.ObjectId,
    });
    return { versionId: String(made._id), n: made.n };
  } finally {
    await CareerDocumentModel.updateOne({ ...where, activeRunId: lock }, { $set: { activeRunId: null } });
  }
}
const whatIsLeft = (content: ContentDoc) => content.kind === "resume" || Boolean(content.letter?.paragraphs.length);

const nameFor = (facts: FactSnapshot, kind: string, company: string, plain = false) => [facts.name, kind === "letter" ? "Cover Letter" : "Resume", company, plain ? "one column" : ""].filter(Boolean).join(" - ").replace(/[^\p{L}\p{N} ().-]+/gu, "").slice(0, 110) || "Document";
/** The same words as a Word file, or as a one-column PDF for application forms. */
export async function getCopy(userId: string, documentId: string, versionId: string, format: "docx" | "plain"): Promise<{ file: Buffer; filename: string }> {
  const { version, content, facts, design } = await published(userId, documentId, versionId);
  const document = await CareerDocumentModel.findOne({ _id: oid(documentId), userId: oid(userId) }).select("company kind").lean();
  if (!document) throw new DocumentError(404, "Document not found.");
  if (format === "docx") return { file: await buildDocx(design, content, facts), filename: `${nameFor(facts, document.kind, document.company)}.docx` };
  try {
    return { file: await plainCopy(version as never), filename: `${nameFor(facts, document.kind, document.company, true)}.pdf` };
  } catch (error) {
    if (error instanceof ChromiumUnavailable) throw new DocumentError(503, "The page printer could not start. Please try again in a minute.");
    throw error;
  }
}

export async function getReaderView(userId: string, documentId: string, versionId: string): Promise<ReaderView> {
  const { version, content, facts } = await published(userId, documentId, versionId);
  return readerView(bufferOf(version.pdf), content, facts);
}

const MAX_PINS = 20;
export async function pinVersion(userId: string, documentId: string, versionId: string, pinned: boolean): Promise<void> {
  await connectToDatabase();
  const where = { documentId: oid(documentId), userId: oid(userId), status: "published" as const };
  if (pinned && (await DocumentVersionModel.countDocuments({ ...where, pinned: true })) >= MAX_PINS) throw new DocumentError(409, `You can keep up to ${MAX_PINS} pinned versions. Unpin one first.`);
  const result = await DocumentVersionModel.updateOne({ ...where, _id: oid(versionId) }, { $set: { pinned } });
  if (!result.matchedCount) throw new DocumentError(404, "Version not found.");
}

export async function compareVersions(userId: string, documentId: string, fromId: string, toId: string): Promise<{ changes: string[]; removed: string[]; added: string[] }> {
  await connectToDatabase();
  const where = { documentId: oid(documentId), userId: oid(userId), status: "published" as const };
  const load = (id: string) => DocumentVersionModel.findOne({ ...where, _id: oid(id) }).select("content design facts maxPages pageCount").lean();
  const [from, to] = await Promise.all([load(fromId), load(toId)]);
  if (!from || !to) throw new DocumentError(404, "Version not found.");
  const side = (row: NonNullable<typeof from>) => ({ content: row.content as ContentDoc, design: row.design as Design, facts: row.facts as FactSnapshot, pageCount: row.pageCount });
  const lines = (row: NonNullable<typeof from>) => { const content = row.content as ContentDoc; return [content.summary, ...content.experience.flatMap((item) => item.bullets), ...content.projects.flatMap((item) => item.bullets), ...(content.letter?.paragraphs ?? [])].flatMap((block) => (block ? [block.text] : [])); };
  const [a, b] = [lines(from), lines(to)];
  return { changes: describeChanges(side(from), side(to)), removed: a.filter((line) => !b.includes(line)).slice(0, 40), added: b.filter((line) => !a.includes(line)).slice(0, 40) };
}

export async function getPdf(userId: string, documentId: string, versionId: string): Promise<{ pdf: Buffer; filename: string; pageCount: number }> {
  await connectToDatabase();
  const owner = oid(userId);
  const [version, document] = await Promise.all([
    DocumentVersionModel.findOne({ _id: oid(versionId), documentId: oid(documentId), userId: owner, status: "published" }).select("pdf facts.name n pageCount").lean(),
    CareerDocumentModel.findOne({ _id: oid(documentId), userId: owner }).select("kind company title").lean(),
  ]);
  if (!version || !document) throw new DocumentError(404, "Version not found.");
  const name = (version.facts as { name?: string })?.name ?? "";
  const filename = [name, document.kind === "letter" ? "Cover Letter" : "Resume", document.company].filter(Boolean).join(" - ").replace(/[^\p{L}\p{N} ().-]+/gu, "").slice(0, 110) || "Document";
  return { pdf: bufferOf(version.pdf), filename: `${filename}.pdf`, pageCount: version.pageCount };
}
