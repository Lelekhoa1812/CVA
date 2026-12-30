import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import mongoose, { Types } from "mongoose";
import { ChromiumUnavailable } from "../../src/lib/documents/browser";
import { trimContent } from "../../src/lib/documents/content";
import { buildSnapshot, contentHash, verbatimContent } from "../../src/lib/documents/facts";
import { readPdf } from "../../src/lib/documents/pdf-read";
import { renderDesigned } from "../../src/lib/documents/render";
import { advanceRun, bestCandidate, bufferOf, emptyState, type RunState } from "../../src/lib/documents/run";
import { seedDesign } from "../../src/lib/documents/templates";
import * as service from "../../src/lib/documents/service";
import { LIMITS, type ContentDoc, type Design } from "../../src/lib/documents/types";
import { CareerDocumentModel } from "../../src/lib/models/CareerDocument";
import { DocumentRunModel } from "../../src/lib/models/DocumentRun";
import { DocumentVersionModel } from "../../src/lib/models/DocumentVersion";
import { JobLeadModel } from "../../src/lib/models/JobLead";
import { UserModel } from "../../src/lib/models/User";
import { fakeDeps, GOOD_REVIEW, STYLE_BRIEF } from "./fake-deps";
import { connectTestDatabase, runSuite } from "./harness";
import { LONG, PRIYA } from "./people";

let ann = "";
let ben = "";
const BASIC_WORDING = { summary: null };
const quiet = { brief: { intent: "both" }, content: BASIC_WORDING, design: {}, review: GOOD_REVIEW };

async function person(profile: object, name: string) {
  const _id = new Types.ObjectId();
  await UserModel.collection.insertOne({ _id, username: `${name}-${_id}`, password: "x", profile } as never);
  return String(_id);
}
async function made(userId = ann, input: Partial<Parameters<typeof service.createDocument>[1]> = {}) {
  const created = await service.createDocument(userId, { kind: "resume", ...input });
  const { deps } = fakeDeps({ ...quiet, content: new Error("offline") });
  await advanceRun(created.runId, deps);
  const { document } = await service.getDocument(userId, created.id);
  assert.equal(document.turns[0].status, "done", document.turns[0].reply);
  return document;
}
async function say(id: string, instruction: string, fake = fakeDeps(quiet), userId = ann) {
  const { runId } = await service.startTurn(userId, id, instruction);
  await advanceRun(runId, fake.deps);
  const { document } = await service.getDocument(userId, id);
  return { document, turn: document.turns[document.turns.length - 1], calls: fake.calls };
}
const version = (id: string | null) => DocumentVersionModel.findById(id).lean();
const lapse = (runId: string) => DocumentRunModel.updateOne({ _id: runId }, { $set: { leaseUntil: new Date(0) } });
const worker = (...args: string[]) => new Promise<string | null>((resolve) => { spawn(process.execPath, ["-r", "tsconfig-paths/register", "-r", "sucrase/register/ts", path.join(__dirname, "killed-worker.ts"), ...args], { stdio: ["ignore", "ignore", "inherit"], env: process.env }).on("exit", (_, signal) => resolve(signal)); });
const refuses = (work: Promise<unknown>, status: number) => assert.rejects(work, (error: unknown) => error instanceof service.DocumentError && error.status === status);

void (async () => {
  await connectTestDatabase();
  await mongoose.connection.dropDatabase();
  await Promise.all([CareerDocumentModel.init(), DocumentRunModel.init(), DocumentVersionModel.init()]);
  ann = await person(PRIYA, "ann");
  ben = await person({ ...PRIYA, name: "Ben Other" }, "ben");
  await runSuite("runs", [
    { name: "malformed resume proof rows cannot erase an added-detail warning", run: async () => {
      const replies: unknown[][] = [[{ n: 1, added: "detailed" }, { n: 1, added: "" }], [{ n: 1 }], [{ n: 1, added: 42 }]];
      for (const [index, lines] of replies.entries()) {
        const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, `malformed-resume-proof-${index}`);
        const before = await made(owner);
        const fake = fakeDeps({
          brief: { intent: "content", contentRequest: "Rewrite the experience bullet" },
          content: { experience: [{ id: "e1", bullets: [{ text: "Prepared detailed reports for customers.", sources: ["e1"] }] }] },
          proof: { lines }, design: {}, review: GOOD_REVIEW,
        });
        const { document, turn } = await say(before.id, "Rewrite the experience bullet", fake, owner);
        assert.equal(turn.status, "done", turn.reply);
        const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
        assert.doesNotMatch(pdf, /Prepared detailed reports for customers/i, `malformed response ${index}`);
        assert.match(pdf, /Prepared reports for customers/i);
        assert.ok(fake.calls.filter((call) => call === "proof").length >= 2, "invalid proof is retried");
        assert.match(turn.reply, /could not confirm/i);
      }
    } },
    { name: "a coordinated director action is not assigned to the applicant in a resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "I reviewed vendor proposals; the director selected the supplier." }] }, "coordinated-actor");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "I reviewed vendor proposals and selected the supplier.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /reviewed vendor proposals and selected the supplier/i);
      assert.match(pdf, /director selected the supplier/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a supervisor's passive action is not attributed to the applicant in a resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "The safety checklist was completed by the supervisor." }] }, "passive-actor");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "I completed the safety checklist.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /I completed the safety checklist/i);
      assert.match(pdf, /completed by the supervisor/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "individual work is not reassigned to a team in a resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "I maintained the warehouse’s barcode scanners and replaced damaged units." }] }, "inverse-actor");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "The warehouse team maintained barcode scanners, and I replaced damaged units.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /team maintained barcode scanners/i);
      assert.match(pdf, /I maintained the warehouse/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a clearly referenced approval object survives in the resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "I reviewed bookings and approved them." }] }, "approval-pronoun");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "I approved bookings.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.match(pdf, /I approved bookings/i);
      assert.doesNotMatch(turn.reply, /could not confirm/i);
    } },
    { name: "an added approval duty returns to the cited source in a resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "At Northstar Clinic, I trained 14 new receptionists in the booking system." }] }, "approval-duty");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "At Northstar Clinic, I trained 14 new receptionists and approved their bookings.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /approved their bookings/i);
      assert.match(pdf, /trained 14 new receptionists/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "swapped language roles return to the cited source in a resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "The safety briefing was delivered in Mandarin, with written materials in English." }] }, "language-roles");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "The safety briefing was delivered in English, with written materials in Mandarin.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /briefing was delivered in English/i);
      assert.match(pdf, /briefing was delivered in Mandarin/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "helping a lead is not promoted to leading in a resume PDF", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "I assisted the project lead with vendor interviews; the lead made the final selection." }] }, "helper-authority");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "I led the vendor interviews and made the final selection.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /I led the vendor interviews/i);
      assert.match(pdf, /assisted the project lead/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a separate positive action survives an earlier negative clause", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "The team never delivered the dashboard; I delivered the training." }] }, "negation-boundary");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "I delivered the training.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.match(pdf, /I delivered the training/i);
      assert.doesNotMatch(turn.reply, /could not confirm/i);
    } },
    { name: "team delivery returns to the cited source in a letter", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "The team delivered the dashboard; I wrote its user guide." }] }, "agency-letter");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the body" }, content: { letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Analyst role at Example Employer.", sources: [] }, { text: "I delivered the dashboard and wrote its user guide.", sources: ["e1"] }], closing: "Kind regards," } }, proof: { sentences: [{ n: 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" }, { n: 2, claims: "delivered dashboard", proof: "team delivered dashboard", verdict: "proved", unproved: "", better: "" }] }, design: {}, review: GOOD_REVIEW });
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /I delivered the dashboard/i);
      assert.match(pdf, /team delivered the dashboard/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "shortening an over-long letter says when it cuts wording", run: async () => {
      const owner = await person(PRIYA, "shorten-cut");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Platform Engineer", company: "Southern Rail Freight" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const letter = (text: string) => ({ letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Platform Engineer role at Southern Rail Freight.", sources: [] }, { text, sources: ["e1"] }], closing: "Kind regards," } });
      let long = true;
      const fake = fakeDeps(
        { brief: { intent: "content", contentRequest: "Rewrite the body" }, content: (request) => letter(/Shorten the letter/.test(request.prompt) ? "I led the settlement rebuild. I managed 900 staff." : "I led the rebuild of the settlement service in TypeScript and PostgreSQL."), design: {}, review: GOOD_REVIEW },
        { render: async (request) => {
          const result = await renderDesigned(request);
          if (!long) return result;
          long = false;
          return { ...result, checks: { ...result.checks, passed: false, issues: [...result.checks.issues, { code: "page_count", blocking: true, message: "It is 2 pages and must be 1.", over: 0.2 }] } };
        } },
      );
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      assert.match(turn.reply, /cut from one letter paragraph/i);
    } },
    { name: "team delivery returns to the cited source in a resume", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "The team delivered the dashboard in June; I wrote its user guide." }] }, "agency-resume");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "I delivered the dashboard in June and wrote its user guide.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const pdf = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /I delivered the dashboard/i);
      assert.match(pdf, /team delivered the dashboard/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a reversed event time is restored from the cited resume source", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Customer complaints fell by 18% during the first quarter after launch." }] }, "event-time");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "Customer complaints fell by 18% in the first quarter before launch.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /before launch/i);
      assert.match(pdf, /after launch/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a reversed event time is restored from the cited cover letter source", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports after launch." }] }, "letter-event-time");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the body" }, content: { letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Analyst role at Example Employer.", sources: [] }, { text: "I prepared reports before launch.", sources: ["e1"] }], closing: "Kind regards," } }, proof: { sentences: [{ n: 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" }, { n: 2, claims: "prepared reports before launch", proof: "Prepared reports after launch", verdict: "proved", unproved: "", better: "" }] }, design: {}, review: GOOD_REVIEW });
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /before launch/i);
      assert.match(pdf, /I prepared reports after launch/i);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "an unavailable proof leaves out an unchecked non-English claim with no clear source match", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example Employer", role: "Analyst", description: "Worked with clients." }] }, "letter-proof-fallback");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the body" }, content: { letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Analyst role at Example Employer.", sources: [] }, { text: "Trabajé en finanzas mensuales para clientes.", sources: ["e1"] }], closing: "Kind regards," } }, proof: new Error("proof unavailable"), design: {}, review: GOOD_REVIEW });
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      assert.ok(fake.calls.filter((call) => call === "proof").length >= 2);
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /finanzas mensuales/i);
      assert.doesNotMatch(pdf, /I worked with clients/);
      assert.match(turn.reply, /left out one sentence/i);
    } },
    { name: "an exhausted letter proof budget leaves out an unchecked claim with no clear source match", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example Employer", role: "Analyst", description: "Worked with clients." }] }, "letter-proof-budget");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the body" }, content: { letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Analyst role at Example Employer.", sources: [] }, { text: "Trabajé en finanzas mensuales para clientes.", sources: ["e1"] }], closing: "Kind regards," } }, design: {}, review: GOOD_REVIEW });
      const complete = fake.deps.complete;
      fake.deps.complete = async (request) => {
        const reply = await complete(request);
        if (request.purpose === "content") await DocumentRunModel.updateOne({ _id: runId }, { $set: { "used.modelCalls": LIMITS.modelCalls } });
        return reply;
      };
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      assert.ok(!fake.calls.includes("proof"));
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /finanzas mensuales/i);
      assert.doesNotMatch(pdf, /I worked with clients/);
      assert.match(turn.reply, /left out one sentence/i);
    } },
    { name: "a cover letter restores source wording when an incorrect proof misses a specific detail", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example Health", role: "Analyst", description: "Reported to the board." }] }, "letter-specificity");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({
        brief: { intent: "content", contentRequest: "Rewrite the body" },
        content: { letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Analyst role at Example Employer.", sources: [] }, { text: "At Example Health, I reported monthly to the board.", sources: ["e1"] }], closing: "Kind regards," } },
        proof: { sentences: [{ n: 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" }, { n: 2, claims: "reported monthly", proof: "Reported to the board", verdict: "proved", unproved: "", better: "" }] }, design: {}, review: GOOD_REVIEW,
      });
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      assert.ok(fake.calls.includes("proof"));
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /monthly/i);
      assert.match(pdf, /I reported to the board/);
      assert.match(pdf, /applying for the Analyst role/);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a cover letter does not publish a sentence omitted from both proof replies", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "The project lead negotiated with suppliers while I prepared the comparison." }] }, "incomplete-letter-proof");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Procurement Analyst", company: "Example Employer", jobText: "You will negotiate supplier terms and coordinate procurement." });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({
        brief: { intent: "content", contentRequest: "Rewrite the body" },
        content: { letter: { greeting: "Dear hiring team,", paragraphs: [{ text: "I am applying for the Procurement Analyst role at Example Employer.", sources: [] }, { text: "I negotiated with suppliers and prepared the comparison.", sources: ["e1"] }], closing: "Kind regards," } },
        proof: { sentences: [{ n: 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" }] }, design: {}, review: GOOD_REVIEW,
      });
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, created.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /I negotiated with suppliers and prepared the comparison/i);
      assert.ok(fake.calls.filter((call) => call === "proof").length >= 2, "an incomplete proof is retried");
      assert.match(pdf, /project lead negotiated with suppliers/i);
      assert.match(turn.reply, /wording from your profile.*proof check/i);
    } },
    { name: "multipart proof retries each consume the document model-call budget", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, "proof-budget");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({
        brief: { intent: "content", contentRequest: "Rewrite the body" },
        content: { letter: { greeting: "Dear hiring team,", paragraphs: Array.from({ length: 13 }, (_, i) => ({ text: `I counted ${i + 2} birds at the pond.`, sources: ["e1"] })), closing: "Kind regards," } },
        proof: ({ prompt }) => ({ sentences: [{ n: Number(prompt.match(/^(\d+)\. /m)?.[1]), claims: "counted birds", verdict: "none", unproved: "counted birds" }] }),
        design: {}, review: GOOD_REVIEW,
      });
      let calls = 0, claimChecks = 0, proofCalls = 0;
      const deps = { ...fake.deps,
        complete: async (request: Parameters<typeof fake.deps.complete>[0]) => { calls += 1; if (request.purpose === "proof") proofCalls += 1; return fake.deps.complete(request); },
        checkClaims: async (args: Parameters<typeof fake.deps.checkClaims>[0]) => { claimChecks += 1; return fake.deps.checkClaims(args); },
      };
      await advanceRun(runId, deps);
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(run?.status, "done");
      assert.ok(proofCalls >= 4, "multiple proof parts and retries ran");
      // The separate claim checker reserves two calls even if its fake returns immediately.
      assert.equal(run!.used!.modelCalls, calls + 2 * claimChecks);
      assert.ok(run!.used!.modelCalls <= LIMITS.modelCalls);
    } },
    { name: "successful multipart proof calls each consume the document model-call budget", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, "proof-budget-success");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({
        brief: { intent: "content", contentRequest: "Rewrite the body" },
        content: { letter: { greeting: "Dear hiring team,", paragraphs: Array.from({ length: 13 }, (_, i) => ({ text: `I counted ${i + 2} birds at the pond.`, sources: ["e1"] })), closing: "Kind regards," } },
        proof: ({ prompt }) => ({ sentences: [...prompt.matchAll(/^(\d+)\. /gm)].map((match) => ({ n: Number(match[1]), claims: "counted birds", verdict: "none", unproved: "counted birds" })) }),
        design: {}, review: GOOD_REVIEW,
      });
      let calls = 0, proofCalls = 0, claimChecks = 0;
      const deps = { ...fake.deps,
        complete: async (request: Parameters<typeof fake.deps.complete>[0]) => { calls += 1; if (request.purpose === "proof") proofCalls += 1; return fake.deps.complete(request); },
        checkClaims: async (args: Parameters<typeof fake.deps.checkClaims>[0]) => { claimChecks += 1; return fake.deps.checkClaims(args); },
      };
      await advanceRun(runId, deps);
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(run?.status, "done");
      assert.ok(proofCalls >= 2, "multiple successful proof parts ran");
      assert.equal(run!.used!.modelCalls, calls + 2 * claimChecks);
      assert.ok(run!.used!.modelCalls <= LIMITS.modelCalls);
    } },
    { name: "parallel proof parts cannot exceed the last model-call budget slot", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, "proof-last-slot");
      const created = await service.createDocument(owner, { kind: "letter", jobTitle: "Analyst", company: "Example Employer" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { runId } = await service.startTurn(owner, created.id, "Rewrite the body");
      const fake = fakeDeps({
        brief: { intent: "content", contentRequest: "Rewrite the body" },
        content: { letter: { greeting: "Dear hiring team,", paragraphs: Array.from({ length: 13 }, (_, i) => ({ text: `I counted ${i + 2} birds at the pond.`, sources: ["e1"] })), closing: "Kind regards," } },
        proof: { sentences: [{ n: 1, claims: "counted birds", verdict: "none", unproved: "counted birds" }] }, design: {}, review: GOOD_REVIEW,
      });
      let proofCalls = 0;
      const deps = { ...fake.deps, complete: async (request: Parameters<typeof fake.deps.complete>[0]) => {
        if (request.purpose === "content") await DocumentRunModel.updateOne({ _id: runId }, { $set: { "used.modelCalls": LIMITS.modelCalls - 1 } });
        if (request.purpose === "proof") { proofCalls += 1; await new Promise((resolve) => setTimeout(resolve, 20)); }
        return fake.deps.complete(request);
      } };
      await advanceRun(runId, deps);
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(proofCalls, 1);
      assert.equal(run!.used!.modelCalls, LIMITS.modelCalls);
    } },
    { name: "a worker that loses its lease cannot start a proof call", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, "proof-lost-lease");
      const before = await made(owner);
      const { runId } = await service.startTurn(owner, before.id, "Rewrite the summary");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "Prepared customer reports.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      let proofCalls = 0;
      const deps = { ...fake.deps, complete: async (request: Parameters<typeof fake.deps.complete>[0]) => {
        if (request.purpose === "content") await DocumentRunModel.updateOne({ _id: runId }, { $set: { owner: "another-worker" } });
        if (request.purpose === "proof") proofCalls += 1;
        return fake.deps.complete(request);
      } };
      await advanceRun(runId, deps);
      const { document } = await service.getDocument(owner, before.id);
      assert.equal(proofCalls, 0);
      assert.equal(document.currentVersionId, before.currentVersionId);
      assert.equal((await DocumentRunModel.findById(runId).lean())?.status, "running");
    } },
    { name: "cancellation before proof prevents further model calls", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, "proof-cancelled");
      const before = await made(owner);
      const { runId } = await service.startTurn(owner, before.id, "Rewrite the summary");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "Prepared customer reports.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW });
      let afterCancellation = 0, cancelled = false;
      const deps = { ...fake.deps, complete: async (request: Parameters<typeof fake.deps.complete>[0]) => {
        if (cancelled) afterCancellation += 1;
        if (request.purpose === "content") { await service.cancelRun(owner, before.id, runId); cancelled = true; }
        return fake.deps.complete(request);
      } };
      await advanceRun(runId, deps);
      const { document } = await service.getDocument(owner, before.id);
      assert.equal(afterCancellation, 0);
      assert.equal(document.currentVersionId, before.currentVersionId);
      assert.equal((await DocumentRunModel.findById(runId).lean())?.status, "cancelled");
    } },
    { name: "resume proof batches and retries each consume the document model-call budget", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [
        { companyName: "One", role: "Analyst", description: "Prepared reports for customers." },
        { companyName: "Two", role: "Analyst", description: "Prepared reports for suppliers." },
      ] }, "resume-proof-budget");
      const before = await made(owner);
      const { runId } = await service.startTurn(owner, before.id, "Rewrite the experience bullets");
      const bullets = (source: string) => Array.from({ length: 8 }, (_, i) => ({ text: `Prepared report number ${i + 2} for the review.`, sources: [source] }));
      const fake = fakeDeps({
        brief: { intent: "content", contentRequest: "Rewrite the experience bullets" },
        content: { experience: [{ id: "e1", bullets: bullets("e1") }, { id: "e2", bullets: bullets("e2") }] },
        proof: { lines: [{ n: 1, added: "" }] }, design: {}, review: GOOD_REVIEW,
      });
      let calls = 0, proofCalls = 0, claimChecks = 0;
      const deps = { ...fake.deps,
        complete: async (request: Parameters<typeof fake.deps.complete>[0]) => { calls += 1; if (request.purpose === "proof") proofCalls += 1; return fake.deps.complete(request); },
        checkClaims: async (args: Parameters<typeof fake.deps.checkClaims>[0]) => { claimChecks += 1; return fake.deps.checkClaims(args); },
      };
      await advanceRun(runId, deps);
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(run?.status, "done");
      assert.ok(proofCalls >= 4, "multiple resume proof parts and retries ran");
      assert.equal(run!.used!.modelCalls, calls + 2 * claimChecks);
      assert.ok(run!.used!.modelCalls <= LIMITS.modelCalls);
    } },
    { name: "unsupported specific summary details go back to source wording even if proof misses them", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example Health", role: "Analyst", timeFrom: "2020", timeTo: "2024", description: "Worked in hospitals. Reported to the board." }] }, "specificity");
      const before = await made(owner);
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "Worked across health and finance. Reported monthly to the board.", sources: ["e1"] } }, proof: { lines: [{ n: 1, added: "" }, { n: 2, added: "" }] }, design: {}, review: GOOD_REVIEW });
      const { document, turn, calls } = await say(before.id, "Rewrite my summary", fake, owner);
      assert.equal(turn.status, "done", turn.reply);
      assert.ok(calls.includes("proof"));
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /health and finance|monthly/i);
      assert.match(pdf, /Reported to the board/);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "an exhausted proof budget restores an unchecked resume rewrite", run: async () => {
      const owner = await person({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers." }] }, "proofbudget");
      const before = await made(owner);
      const { runId } = await service.startTurn(owner, before.id, "Rewrite my summary");
      const fake = fakeDeps({ brief: { intent: "content", contentRequest: "Rewrite the summary" }, content: { summary: { text: "Prepared reports for customers efficiently.", sources: ["e1"] } }, design: {}, review: GOOD_REVIEW });
      const complete = fake.deps.complete;
      fake.deps.complete = async (request) => {
        const reply = await complete(request);
        if (request.purpose === "content") await DocumentRunModel.updateOne({ _id: runId }, { $set: { "used.modelCalls": LIMITS.modelCalls } });
        return reply;
      };
      await advanceRun(runId, fake.deps);
      const { document } = await service.getDocument(owner, before.id);
      const turn = document.turns[document.turns.length - 1];
      assert.equal(turn.status, "done", turn.reply);
      assert.ok(!fake.calls.includes("proof"), "the proof budget was exhausted before the call");
      const published = (await version(document.currentVersionId))!;
      const pdf = (await readPdf(bufferOf(published.pdf))).pages.map((page) => page.text).join(" ");
      assert.doesNotMatch(pdf, /efficiently/i);
      assert.match(pdf, /Prepared reports for customers/);
      assert.match(turn.reply, /could not confirm/i);
    } },
    { name: "a first resume is made even when no model answers, and says so", run: async () => {
      const created = await service.createDocument(ann, { kind: "resume" });
      await advanceRun(created.runId, fakeDeps({}).deps);
      const { document } = await service.getDocument(ann, created.id);
      assert.equal(document.versions.length, 1);
      assert.equal(document.busy, false);
      assert.match(document.turns[0].reply, /ready.*wording from your profile/);
      assert.match(document.versions[0].warnings.join(), /check of how it looks/);
      const run = await DocumentRunModel.findById(created.runId).lean();
      assert.equal(run!.state, null);
    } },
    { name: "a page that is too long with small print loses words, not its layout", run: async () => {
      const bullets = (content: ContentDoc) => content.experience.reduce((sum, item) => sum + item.bullets.length, 0);
      const all = LONG.experiences.reduce((sum, item) => sum + item.description.split("\n").length, 0);
      const plan = { style: { accent: "#20344d", bodyFont: "source-sans-3" }, rows: [{ columns: [{ blocks: ["name", { type: "experience", style: "timeline" }] }, { width: 55, fill: "accent", text: "white", blocks: ["skills", "education"] }] }] };
      const fake = fakeDeps({ ...quiet, brief: { intent: "both", styleRequest: "navy sidebar and a timeline", asks: ["navy sidebar"], maxPages: 1 }, design: plan });
      const print = fake.deps.render;
      fake.deps.render = async (args) => {
        const result = await print(args);
        const squeezed = [{ code: "page_count", blocking: true, over: 0.08, message: "It is 2 pages and must be 1." }, { code: "small_text", blocking: true, message: "“Profile” is 7.7 pt. The minimum is 8 pt." }];
        return bullets(args.content) >= all ? { ...result, checks: { ...result.checks, passed: false, issues: squeezed } } : result;
      };
      const created = await service.createDocument(await person(LONG, "long"), { kind: "resume", instruction: "One page, navy sidebar and my jobs on a timeline" });
      await advanceRun(created.runId, fake.deps);
      const { document } = await service.getDocument(String((await CareerDocumentModel.findById(created.id).lean())!.userId), created.id);
      const design = (await version(document.currentVersionId))!.design as Design;
      assert.match(JSON.stringify(design.layout), /timeline/);
      assert.equal(design.params.accent, "#20344d");
      assert.doesNotMatch(document.turns[0].reply, /simpler one/);
    } },
    { name: "an exact restyle uses no model and leaves every word alone", run: async () => {
      const before = await made();
      const { document, turn, calls } = await say(before.id, "Make it one page, navy headings, Georgia, projects before experience");
      assert.deepEqual(calls, []);
      assert.equal(turn.status, "done", turn.reply);
      const [a, b] = [await version(before.currentVersionId), await version(document.currentVersionId)];
      assert.equal(contentHash(a!.content as ContentDoc), contentHash(b!.content as ContentDoc));
      const design = b!.design as Design;
      assert.equal(design.params.bodyFont, "gelasio");
      assert.equal(design.params.accent, "#1b2a4e");
      assert.ok(design.order.indexOf("projects") < design.order.indexOf("experience"));
      assert.equal(b!.pageCount, 1);
      const text = (await readPdf(bufferOf(b!.pdf))).pages[0].text;
      for (const fact of ["Priya", "Harbourline Payments", "Freightwise", "A$14,000"]) assert.ok(text.includes(fact), fact);
      assert.ok(turn.versionN === 2 && document.versions[0].changes.length >= 2);
    } },
    { name: "refusals and lists of contact details are followed on the page, and the reply is true", run: async () => {
      const before = await made();
      const page = async (id: string | null) => (await readPdf(bufferOf((await version(id))!.pdf))).pages.map((item) => item.text).join(" ");
      const kept = await say(before.id, "Keep it on one page and don't remove the email", fakeDeps({}));
      assert.equal(kept.turn.status, "done", kept.turn.reply);
      assert.match(await page(kept.document.currentVersionId), /priya\.raman@example\.com/);
      assert.doesNotMatch(kept.turn.reply, /hidden/);
      const hidden = await say(before.id, "Hide my phone and email", fakeDeps({}));
      assert.match(hidden.turn.reply, /Phone and email hidden/);
      assert.doesNotMatch(await page(hidden.document.currentVersionId), /priya\.raman@example\.com|0400 111 222/);
      // The model reads a wording that code does not know; what code read still wins.
      const back = await say(before.id, "Bring my email back, and whatever people ring me on", fakeDeps({ ...quiet, brief: { intent: "style", styleRequest: "", showContacts: ["phone"], hideContacts: ["email"] } }));
      assert.match(await page(back.document.currentVersionId), /priya\.raman@example\.com[\s\S]*0400 111 222/);
    } },
    { name: "what the profile could not give is said in the first reply", run: async () => {
      const owner = await person({ ...PRIYA, experiences: [...PRIYA.experiences, { description: "Volunteered at the shelter for 3 years" }] }, "partial");
      const document = await made(owner);
      assert.match(document.turns[0].reply, /One job has no title or employer.*Volunteered at the shelter/);
      assert.equal(document.profileChanged, false);
    } },
    { name: "a model asked only to restyle cannot change a fact", run: async () => {
      const before = await made();
      const { document, turn } = await say(before.id, "Give it a warmer, more bookish feel", fakeDeps({ brief: STYLE_BRIEF, design: { idea: "Warm and bookish", style: { accent: "#7a3b1d" }, company: "Google", rows: [{ blocks: [{ type: "name", text: "CEO of Google" }, "contact", { type: "stats", items: [{ value: "9,000", label: "staff at Google" }] }, "Google", "summary", "experience"] }] }, review: GOOD_REVIEW }));
      assert.equal(turn.status, "done", turn.reply);
      const [a, b] = [await version(before.currentVersionId), await version(document.currentVersionId)];
      assert.equal(contentHash(a!.content as ContentDoc), contentHash(b!.content as ContentDoc));
      assert.equal((b!.design as Design).css, "");
      assert.doesNotMatch((await readPdf(bufferOf(b!.pdf))).pages.map((page) => page.text).join(), /Google/);
    } },
    { name: "an invented figure never reaches the page, and wording the person supplies does", run: async () => {
      const before = await made();
      const content = { experience: [{ id: "e1", bullets: [{ text: "Led eight people on the settlement rebuild.", sources: ["e1", "m1"] }, { text: "Lifted revenue by 65%.", sources: ["e1"] }] }] };
      const { document, turn } = await say(before.id, "Add that I led eight people on the settlement rebuild", fakeDeps({ ...quiet, brief: { intent: "content", contentRequest: "add it", stated: ["I led eight people on the settlement rebuild"] }, content }));
      assert.equal(turn.status, "done", turn.reply);
      const text = (await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages.map((page) => page.text).join(" ");
      assert.match(text, /Led eight people/);
      assert.doesNotMatch(text, /65%/);
    } },
    { name: "a design that keeps failing falls back, and the limits hold", run: async () => {
      const before = await made();
      const fake = fakeDeps({ brief: STYLE_BRIEF, design: { style: { accent: "#7a3b1d" }, rows: [{ blocks: ["name", "summary", "experience"] }], shapes: [{ kind: "rect", colour: "ink", x: 0, y: 0, w: 210, h: 297, on: "all" }] }, review: GOOD_REVIEW });
      const { turn, document } = await say(before.id, "Make the bullets tiny and elegant", fake);
      assert.equal(turn.status, "done", turn.reply);
      const run = await DocumentRunModel.findById(turn.id).lean();
      assert.ok(run!.used!.renders <= LIMITS.renders && run!.used!.modelCalls <= LIMITS.modelCalls && run!.used!.reviews <= LIMITS.reviews);
      assert.equal(((await version(document.currentVersionId))!.checks as { passed: boolean }).passed, true);
      assert.equal(await DocumentVersionModel.countDocuments({ runId: run!._id }), 1, "drafts are removed");
    } },
    { name: "a turn that cannot pass leaves the current version alone", run: async () => {
      const before = await made();
      const fake = fakeDeps(quiet);
      const render = fake.deps.render;
      fake.deps.render = async (request) => { const result = await render(request); return { ...result, checks: { ...result.checks, passed: false, issues: [{ code: "overflow", blocking: true, message: "Text runs off the page." }] } }; };
      const { turn, document } = await say(before.id, "navy headings", fake);
      assert.equal(turn.status, "failed");
      assert.match(turn.reply, /current version is unchanged/);
      assert.equal(document.currentVersionId, before.currentVersionId);
      assert.equal(document.busy, false);
      assert.equal(document.versions.length, 1);
    } },
    { name: "when no model answers a free request, nothing is saved and the person is told", run: async () => {
      const before = await made();
      const { turn, document } = await say(before.id, "Make it feel like a jazz record sleeve", fakeDeps({}));
      assert.equal(turn.status, "failed");
      assert.match(turn.reply, /nothing has changed/);
      assert.equal(document.versions.length, 1);
    } },
    { name: "the better of two candidates wins, not the later", run: () => {
      const candidate = (attempt: number, passed: boolean, blocking: number, reviewed: boolean) => ({ id: String(attempt), attempt, passed, blocking, reviewed });
      assert.equal(bestCandidate({ candidates: [candidate(1, true, 0, true), candidate(2, true, 2, true), candidate(3, false, 0, false)] })!.attempt, 1);
      assert.equal(bestCandidate({ candidates: [candidate(1, true, 1, true), candidate(2, true, 0, true)] })!.attempt, 2);
      assert.equal(bestCandidate({ candidates: [candidate(1, false, 0, false)] }), null);
    } },
    { name: "one page for a long career leaves lines out, says so, and gives them back", run: async () => {
      const owner = await person(LONG, "long");
      const before = await made(owner);
      assert.ok(before.pageCount > 1);
      const short = await say(before.id, "Make it one page", fakeDeps(quiet), owner);
      assert.equal(short.turn.status, "done", short.turn.reply);
      assert.equal(short.document.pageCount, 1);
      assert.match(short.turn.reply, /left out \d+ lines/);
      const navy = await say(before.id, "navy headings", fakeDeps(quiet), owner);
      assert.equal(navy.document.pageCount, 1, "the page limit stays in force");
      const long = await say(before.id, "no page limit", fakeDeps(quiet), owner);
      assert.equal(contentHash((await version(long.document.currentVersionId))!.content as ContentDoc), contentHash((await version(before.currentVersionId))!.content as ContentDoc));
    } },
    { name: "two columns come with a plain warning", run: async () => {
      const { document } = await say((await made()).id, "Use two columns");
      assert.equal(document.versions[0].columns, 2);
      assert.match(document.versions[0].warnings.join(), /application systems/);
    } },
    { name: "undo goes back one step and keeps the history", run: async () => {
      const before = await made();
      await say(before.id, "burgundy headings");
      const { document, turn } = await say(before.id, "undo");
      assert.equal(document.versions.length, 3);
      assert.match(turn.reply, /version 1 again/);
      assert.deepEqual((await version(document.currentVersionId))!.design, (await version(before.currentVersionId))!.design);
    } },
    { name: "going back in everyday words restores the very page that was there", run: async () => {
      const before = await made();
      await say(before.id, "burgundy headings");
      await say(before.id, "green headings");
      const first = await say(before.id, "no I liked the first one better, go back to how it was at the very start");
      assert.match(first.turn.reply, /version 1 again/);
      assert.deepEqual((await version(first.document.currentVersionId))!.content, (await version(before.currentVersionId))!.content);
      let asked = "";
      const second = await say(before.id, "hmm, go back to how it was before you made it green", fakeDeps({ ...quiet, brief: (request: { prompt: string }) => { asked = request.prompt; return { intent: "content", goBackTo: 2, contentRequest: "go back" }; } }));
      assert.match(asked, /2: burgundy headings/);
      assert.match(second.turn.reply, /version 2 again/);
      const gone = await say(before.id, "go back to version 40");
      assert.match(gone.turn.reply, /not kept any more/);
    } },
    { name: "a false claim that was asked for is refused out loud", run: async () => {
      const before = await made();
      const { turn } = await say(before.id, "say I have a PhD in physics", fakeDeps({ ...quiet, brief: { intent: "content", contentRequest: "Say they have a PhD in physics", wordingAsks: ["says they have a PhD in physics"] }, content: { summary: { text: "Software engineer.", sources: ["summary"] } }, wording: { answers: [{ n: 1, done: "no", why: "Your profile does not say so, so it was left out" }] } }));
      assert.match(turn.reply, /Not done in the wording: says they have a PhD/);
    } },
    { name: "without Chromium the first version uses the basic layout, and a designed one is never replaced by it", run: async () => {
      const offline = () => { const fake = fakeDeps(quiet); fake.deps.render = async () => { throw new ChromiumUnavailable("no browser"); }; return fake; };
      const created = await service.createDocument(ann, { kind: "resume" });
      await advanceRun(created.runId, offline().deps);
      const { document } = await service.getDocument(ann, created.id);
      assert.equal(document.versions[0].engine, "basic");
      assert.match(document.versions[0].warnings.join(), /basic layout/);
      const designed = await made();
      const { turn, document: after } = await say(designed.id, "navy headings", offline());
      assert.equal(turn.status, "failed");
      assert.equal(after.currentVersionId, designed.currentVersionId);
    } },
    { name: "a worker killed at any point is resumed from the last saved step, once", run: async () => {
      const document = await made();
      const points: Array<[string, string]> = [["brief", "inside"], ["content", "start"], ["design", "inside"], ["render", "inside"], ["render", "saved"], ["review", "inside"], ["publish", "start"]];
      let expected = 1;
      for (const [step, moment] of points) {
        const { runId } = await service.startTurn(ann, document.id, "Make it feel warmer");
        assert.equal(await worker(runId, step, moment), "SIGKILL", `${step} ${moment}`);
        assert.equal((await service.getRun(ann, document.id, runId)).resume, false, "the claim is still held");
        const idle = fakeDeps({ brief: STYLE_BRIEF, design: { style: { accent: "#7a3b1d" } }, review: GOOD_REVIEW });
        await advanceRun(runId, idle.deps);
        assert.deepEqual(idle.calls, [], "nobody else may work on it yet");
        await lapse(runId);
        assert.equal((await service.getDocument(ann, document.id)).resumeRunId, runId, "reopening the document picks it up");
        // Three requests arrive together. One of them gets the run.
        const fakes = [0, 1, 2].map(() => fakeDeps({ brief: STYLE_BRIEF, design: { style: { accent: "#7a3b1d" } }, review: GOOD_REVIEW }));
        await Promise.all(fakes.map((fake) => advanceRun(runId, fake.deps)));
        expected += 1;
        const { document: after } = await service.getDocument(ann, document.id);
        assert.equal(after.turns[after.turns.length - 1].status, "done", `${step} ${moment}`);
        assert.equal(after.versions.length, expected, `${step} ${moment}`);
        assert.equal(after.versions[0].n, expected);
        assert.equal((await DocumentRunModel.findById(runId).lean())!.claims, 2);
        assert.ok(fakes.filter((fake) => fake.calls.length).length <= 1);
        if (step === "review" || step === "publish") assert.ok(!fakes.some((fake) => fake.calls.includes("design")), "finished steps are not repeated");
      }
    } },
    { name: "a cached render resumes the same refill after a worker dies while saving it", run: async () => {
      const facts = buildSnapshot(PRIYA);
      const original = verbatimContent("resume", facts);
      const trimmed = trimContent(original, facts, 0.22);
      const cuts = (content: ContentDoc) => content.omitted.filter((item) => item.cut).length;
      assert.ok(cuts(trimmed) > 0, "fixture has lines to restore");
      const prepare = async () => {
        const created = await service.createDocument(ann, { kind: "resume" });
        const state: RunState = {
          ...emptyState(), content: trimmed, facts, design: seedDesign("harbour"), trims: 1,
          brief: { intent: "both", styleRequest: "", contentRequest: "", wants: {}, stated: [], reply: "", refreshProfile: false, simple: true },
        };
        await DocumentRunModel.updateOne({ _id: created.runId }, { $set: { step: "render", state } });
        return created;
      };
      const control = await prepare();
      await advanceRun(control.runId, fakeDeps().deps);
      const expected = await DocumentVersionModel.findOne({ runId: control.runId, status: "published" }).lean();
      assert.ok(expected);
      assert.ok(cuts(expected.content as ContentDoc) < cuts(trimmed), "control restored cut lines");
      const recovered = await prepare();
      assert.equal(await worker(recovered.runId, "render", "candidate-saved"), "SIGKILL");
      const interruption = await DocumentRunModel.findById(recovered.runId).lean();
      assert.equal(interruption?.step, "render");
      assert.equal((interruption?.state as RunState).candidates.length, 0);
      const draft = await DocumentVersionModel.findOne({ runId: recovered.runId, status: "candidate" }).lean();
      assert.ok(draft);
      assert.equal(cuts(draft.content as ContentDoc), cuts(trimmed));
      await lapse(recovered.runId);
      const { deps } = fakeDeps();
      const render = deps.render;
      const resumedCuts: number[] = [];
      deps.render = async (request) => { resumedCuts.push(cuts(request.content)); return render(request); };
      await advanceRun(recovered.runId, deps);
      assert.ok(resumedCuts.length > 0, "resuming the saved roomy draft must still try restoring lines");
      assert.ok(resumedCuts.every((count) => count < cuts(trimmed)), "the cached draft is reused without printing it again");
      const actual = await DocumentVersionModel.findOne({ runId: recovered.runId, status: "published" }).lean();
      assert.ok(actual);
      assert.equal(contentHash(actual.content as ContentDoc), contentHash(expected.content as ContentDoc));
      assert.equal(await DocumentVersionModel.countDocuments({ runId: recovered.runId }), 1);
    } },
    { name: "a crash between publishing and tidying up does not make a second version", run: async () => {
      const document = await made();
      const { runId } = await service.startTurn(ann, document.id, "navy headings");
      let snapshot: object | null = null;
      await advanceRun(runId, fakeDeps(quiet, { onStep: async (step, phase) => { if (step === "publish" && phase === "start") snapshot = await DocumentRunModel.findById(runId).lean(); } }).deps);
      const saved = snapshot as unknown as { state: object; status: string };
      await DocumentRunModel.updateOne({ _id: runId }, { $set: { state: saved.state, status: "running", step: "publish", leaseUntil: null } });
      await CareerDocumentModel.updateOne({ _id: document.id }, { $set: { activeRunId: runId, versionCounter: 1, currentVersionId: document.currentVersionId } });
      await advanceRun(runId, fakeDeps(quiet).deps);
      const after = (await service.getDocument(ann, document.id)).document;
      assert.equal(after.versions.length, 2);
      assert.equal(after.currentVersionId, after.versions[0].id);
      assert.equal(after.busy, false);
    } },
    { name: "cancellation during publication finishes one version and preserves the previous one", run: async () => {
      const before = await made();
      const { runId } = await service.startTurn(ann, before.id, "navy headings");
      let reached!: () => void, release!: () => void;
      const paused = new Promise<void>((resolve) => { reached = resolve; });
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const original = DocumentVersionModel.updateOne;
      const call = original.bind(DocumentVersionModel) as unknown as (filter: unknown, update: unknown, options?: unknown) => Promise<{ matchedCount: number }>;
      let intercepted = false;
      (DocumentVersionModel as unknown as { updateOne: unknown }).updateOne = async (filter: unknown, update: unknown, options?: unknown) => {
        const result = await call(filter, update, options);
        const change = update as { $set?: { status?: string } };
        if (!intercepted && result.matchedCount && change.$set?.status === "published") {
          intercepted = true;
          reached();
          await gate;
        }
        return result;
      };
      const work = advanceRun(runId, fakeDeps(quiet).deps);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([paused, work.then(() => { throw new Error("Worker finished before the publication boundary"); }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Publication boundary timed out")), 20_000); })]);
        const published = await DocumentVersionModel.findOne({ runId, status: "published" }).lean();
        assert.ok(published, "the candidate was promoted before the pause");
        const during = (await service.getDocument(ann, before.id)).document;
        assert.equal(during.currentVersionId, before.currentVersionId);
        assert.equal(during.busy, true);
        const cancellation = await service.cancelRun(ann, before.id, runId);
        assert.equal(cancellation.status, "running");
        release();
        await work;
        const after = (await service.getDocument(ann, before.id)).document;
        assert.equal(after.busy, false);
        assert.equal(after.currentVersionId, String(published._id));
        assert.equal(after.versions.length, 2);
        assert.ok(after.versions.some((item) => item.id === before.currentVersionId));
        assert.equal(await DocumentVersionModel.countDocuments({ runId, status: "published" }), 1);
        assert.equal((await DocumentRunModel.findById(runId).lean())?.status, "done");
      } finally {
        if (timer) clearTimeout(timer);
        release();
        await work.catch(() => undefined);
        (DocumentVersionModel as unknown as { updateOne: unknown }).updateOne = original;
      }
    } },
    { name: "cancelling stops the work and changes nothing", run: async () => {
      const document = await made();
      const { runId } = await service.startTurn(ann, document.id, "Make it feel warmer");
      let started!: () => void;
      const waiting = new Promise<void>((resolve) => { started = resolve; });
      let stopped = false;
      const fake = fakeDeps({ brief: STYLE_BRIEF, design: (request) => new Promise((_, reject) => { started(); request.signal!.addEventListener("abort", () => { stopped = true; reject(request.signal!.reason); }); }) });
      const work = advanceRun(runId, fake.deps);
      await waiting;
      const turn = await service.cancelRun(ann, document.id, runId);
      assert.equal(turn.status, "cancelled");
      await work;
      assert.equal(stopped, true, "the model call in progress was stopped");
      const after = (await service.getDocument(ann, document.id)).document;
      assert.deepEqual([after.busy, after.versions.length, after.currentVersionId], [false, 1, document.currentVersionId]);
      assert.equal(await DocumentVersionModel.countDocuments({ documentId: document.id, status: "candidate" }), 0);
      assert.equal((await say(document.id, "navy headings")).turn.status, "done", "the next message works");
    } },
    { name: "one message at a time", run: async () => {
      const document = await made();
      const results = await Promise.allSettled([1, 2, 3].map(() => service.startTurn(ann, document.id, "navy headings")));
      assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
      await refuses(service.restoreVersion(ann, document.id, document.versions[0].id), 409);
      await refuses(service.startTurn(ann, document.id, "again"), 409);
    } },
    { name: "the last 30 versions are kept, and pinned ones always", run: async () => {
      const document = await made();
      const first = document.versions[0].id;
      await service.pinVersion(ann, document.id, first, true);
      const second = (await say(document.id, "navy headings")).document.currentVersionId!;
      for (let i = 0; i < 33; i += 1) await service.restoreVersion(ann, document.id, first);
      const { versions, currentVersionId } = (await service.getDocument(ann, document.id)).document;
      assert.equal(versions.length, LIMITS.keepVersions + 1);
      assert.ok(versions.some((item) => item.id === first) && !versions.some((item) => item.id === second));
      assert.equal(versions[0].id, currentVersionId);
      assert.equal(versions[0].n, 35);
    } },
    { name: "restore, rename, duplicate, compare and delete", run: async () => {
      const document = await made();
      const changed = (await say(document.id, "burgundy headings and Garamond")).document;
      const comparison = await service.compareVersions(ann, document.id, changed.versions[1].id, changed.versions[0].id);
      assert.ok(comparison.changes.length >= 2 && !comparison.added.length && !comparison.removed.length);
      const back = await service.restoreVersion(ann, document.id, changed.versions[1].id);
      assert.equal(back.n, 3);
      assert.equal((await service.renameDocument(ann, document.id, "For Acme")).title, "For Acme");
      const copy = await service.duplicateDocument(ann, document.id);
      await service.deleteDocument(ann, document.id);
      assert.equal(await DocumentVersionModel.countDocuments({ documentId: document.id }), 0);
      assert.equal(await DocumentRunModel.countDocuments({ documentId: document.id }), 0);
      await refuses(service.getDocument(ann, document.id), 404);
      const kept = (await service.getDocument(ann, copy.id)).document;
      assert.equal(kept.versions.length, 1);
      assert.ok((await service.getPdf(ann, copy.id, kept.currentVersionId!)).pdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
    } },
    { name: "nobody can reach another person's documents", run: async () => {
      const document = await made();
      const { id } = document;
      const v = document.versions[0].id;
      const run = document.turns[0].id;
      assert.ok(!(await service.listDocuments(ben)).some((item) => item.id === id));
      for (const attempt of [
        () => service.getDocument(ben, id), () => service.startTurn(ben, id, "hello"), () => service.getRun(ben, id, run), () => service.cancelRun(ben, id, run), () => service.renameDocument(ben, id, "x"), () => service.deleteDocument(ben, id), () => service.duplicateDocument(ben, id),
        () => service.restoreVersion(ben, id, v), () => service.pinVersion(ben, id, v, true), () => service.compareVersions(ben, id, v, v), () => service.getPdf(ben, id, v), () => service.getDocument(ann, "not-an-id"), () => service.getDocument(ann, "aaaaaaaaaaaa"),
      ]) await refuses(attempt(), 404);
      const own = await made(ben);
      await refuses(service.getPdf(ben, own.id, v), 404);
      assert.equal((await service.getDocument(ann, id)).document.title, document.title);
      const lead = new Types.ObjectId();
      await JobLeadModel.collection.insertOne({ _id: lead, userId: new Types.ObjectId(ann), title: "Platform Engineer", company: "Southern Rail", canonicalJobDescription: "Keep the trains running." } as never);
      await refuses(service.createDocument(ben, { kind: "letter", leadId: String(lead) }), 404);
      const letter = await service.createDocument(ann, { kind: "letter", leadId: String(lead) });
      const saved = await CareerDocumentModel.findById(letter.id).lean();
      assert.deepEqual([saved!.company, saved!.jobText, saved!.title], ["Southern Rail", "Keep the trains running.", "Cover letter: Platform Engineer, Southern Rail"]);
      const linked = await service.listDocuments(ann, String(lead));
      assert.equal(linked.length, 1);
      assert.equal(linked[0].id, letter.id);
      assert.equal(linked[0].leadId, String(lead));
      assert.ok(!(await service.listDocuments(ben, String(lead))).length);
      const opened = (await service.getDocument(ann, letter.id)).document;
      assert.ok(Array.isArray(opened.versions[0]?.omitted ?? []));
    } },
    { name: "a version summary lists omitted lines without the cut internals", run: async () => {
      const document = await made();
      const versionId = document.versions[0].id;
      // A version saved before its lines were stored: they are worked out from its content.
      await DocumentVersionModel.updateOne({ _id: versionId }, { $set: { "content.omitted": [{ what: "Night shift at Wattle House", reason: "space", cut: { factId: "experience.1", index: 0, block: { id: "b1", text: "Kept the night log." } } }] }, $unset: { omittedLines: "", factsHash: "" } });
      const shown = (await service.getDocument(ann, document.id)).document.versions.find((item) => item.id === versionId);
      assert.deepEqual(shown?.omitted, [{ what: "Night shift at Wattle House", reason: "space" }]);
    } },
    { name: "a version summary lists a source line the rewrite left out of a kept job", run: async () => {
      const document = await made();
      const versionId = document.versions[0].id;
      const row = await DocumentVersionModel.findById(versionId).lean();
      const content = row!.content as ContentDoc;
      const dropped = content.experience[0].bullets.pop()!;
      content.omitted = [];
      // A version saved before its lines were stored: they are worked out from its content.
      await DocumentVersionModel.updateOne({ _id: versionId }, { $set: { content }, $unset: { omittedLines: "", factsHash: "" } });
      const shown = (await service.getDocument(ann, document.id)).document.versions.find((item) => item.id === versionId);
      assert.ok(shown?.omitted.some((item) => item.reason === "relevance" && item.what.includes(dropped.text)), JSON.stringify(shown?.omitted));
    } },
    { name: "a changed profile is noticed and brought in when asked", run: async () => {
      const owner = await person(PRIYA, "moved");
      const before = await made(owner);
      assert.equal(before.profileChanged, false);
      await UserModel.collection.updateOne({ _id: new Types.ObjectId(owner) }, { $set: { "profile.phone": "0499 111 222" } });
      assert.equal((await service.getDocument(owner, before.id)).document.profileChanged, true);
      const { document, turn } = await say(before.id, "Use my latest profile details", fakeDeps(quiet), owner);
      assert.equal(turn.status, "done", turn.reply);
      assert.equal(document.profileChanged, false);
      assert.match((await readPdf(bufferOf((await version(document.currentVersionId))!.pdf))).pages[0].text, /0499 111 222/);
    } },
  ]);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
})();
