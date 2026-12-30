import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import mammoth from "mammoth";
import mongoose, { Types } from "mongoose";
import { startingDesign, designPage } from "../../src/lib/documents/agent";
import { buildDocx } from "../../src/lib/documents/docx";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { readLayout, findBlock, settlePhoto, hasSideColumns } from "../../src/lib/documents/layout";
import { describeLook, LookError, mainColours, solidAreas } from "../../src/lib/documents/look";
import { deletePhoto, photoFor, photoUrl, pictureSize, readPhoto, redraw, savePhoto } from "../../src/lib/documents/photo";
import { mixesUp, plainCopy, plainDesign, renderPlain } from "../../src/lib/documents/plain";
import { pdfToImages, readPdf } from "../../src/lib/documents/pdf-read";
import { checkAsk } from "../../src/lib/documents/planner";
import { renderDesigned } from "../../src/lib/documents/render";
import { advanceRun, copyVersion } from "../../src/lib/documents/run";
import * as service from "../../src/lib/documents/service";
import type { ContentDoc, Design, FactSnapshot } from "../../src/lib/documents/types";
import { applyEdits, editableParts, namesAMissingLine, placeParts } from "../../src/lib/documents/words";
import { plainLetter } from "../../src/lib/documents/content";
import { DocumentPhotoModel } from "../../src/lib/models/DocumentPhoto";
import { CareerDocumentModel } from "../../src/lib/models/CareerDocument";
import { DocumentVersionModel } from "../../src/lib/models/DocumentVersion";
import { UserModel } from "../../src/lib/models/User";
import { lockResume } from "../../src/lib/auto-apply/resume-choice";
import { fakeDeps } from "./fake-deps";
import { connectTestDatabase, runSuite } from "./harness";
import { LINH, PRIYA } from "./people";

const facts = buildSnapshot(PRIYA as never);
const content = verbatimContent("resume", facts);
const letter = plainLetter(facts, { jobTitle: "Staff Engineer", company: "Example Rail" });
const SIDE = { style: { accent: "#1b2a4e" }, rows: [{ columns: [{ width: 64, fill: "accent", text: "white", blocks: [{ type: "contact", style: "stack" }, { type: "skills", style: "list" }, "languages"] }, { blocks: ["name", "headline", "summary", "experience", "projects", "education"] }] }] };
const sided: Design = { ...startingDesign("resume", "ledger"), layout: readLayout(SIDE as never).layout! };
const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
/** Set KEEP to a folder to look at the pages. */
const keep = async (name: string, pdf: Buffer) => { if (process.env.KEEP) for (const [i, page] of (await pdfToImages(pdf)).entries()) writeFileSync(`${process.env.KEEP}/${name}-${i + 1}.png`, page.png); };
const refuses = (work: Promise<unknown>, status: number, words?: RegExp) => assert.rejects(work, (error: unknown) => error instanceof service.DocumentError && error.status === status && (!words || words.test(error.message)));
/** A face-like picture: blue top left, so a turned or stretched photo shows. */
function picture(width = 600, height = 800) {
  const canvas = createCanvas(width, height);
  const c = canvas.getContext("2d");
  c.fillStyle = "#c9d6df"; c.fillRect(0, 0, width, height);
  c.fillStyle = "#3b5b8c"; c.fillRect(width * 0.15, height * 0.6, width * 0.7, height * 0.4);
  c.fillStyle = "#d9a679"; c.beginPath(); c.arc(width / 2, height * 0.36, width * 0.24, 0, Math.PI * 2); c.fill();
  return canvas;
}
const PNG = () => picture().toBuffer("image/png");
let ann = ""; let ben = "";
async function person(profile: object) { const _id = new Types.ObjectId(); await UserModel.collection.insertOne({ _id, username: String(_id), password: "x", profile } as never); return String(_id); }
async function document(userId: string, kind: "resume" | "letter" = "resume", design?: Design) {
  const created = await service.createDocument(userId, { kind });
  await advanceRun(created.runId, fakeDeps({ brief: { intent: "both" }, content: new Error("offline"), design: design ? { ...design.layout, style: SIDE.style } : {}, review: { briefMatch: 2, issues: [] } }).deps);
  return (await service.getDocument(userId, created.id)).document;
}

/** Reads what MongoDB reads for `fn`, from the profiler on this test database. */
async function profiled<T>(fn: () => Promise<T>): Promise<{ result: T; reads: Array<{ ns: string; projection?: Record<string, unknown>; docsExamined?: number }> }> {
  const db = mongoose.connection.db!;
  await db.collection("system.profile").drop().catch(() => undefined);
  await db.command({ profile: 2 });
  try {
    const result = await fn();
    const rows = await db.collection("system.profile").find({ op: "query" }).toArray();
    return { result, reads: rows.map((row) => ({ ns: String(row.ns), projection: row.command?.projection as Record<string, unknown> | undefined, docsExamined: row.docsExamined as number | undefined })) };
  } finally {
    await db.command({ profile: 0 });
  }
}
/** Every stage name in an explain plan, including the stages under each input. */
const stageNames = (plan: unknown): string[] => {
  const node = plan as { stage?: string; inputStage?: unknown; inputStages?: unknown[] } | null;
  if (!node) return [];
  return [node.stage ?? "", ...stageNames(node.inputStage), ...(node.inputStages ?? []).flatMap(stageNames)].filter(Boolean);
};

void (async () => {
  await connectTestDatabase();
  await mongoose.connection.dropDatabase();
  await Promise.all([CareerDocumentModel.init(), DocumentVersionModel.init(), DocumentPhotoModel.init()]);
  [ann, ben] = [await person(PRIYA), await person({ ...PRIYA, name: "Ben Other" })];
  await runSuite("extras", [
    { name: "the version list reads small stored fields, never each version's content or facts", run: async () => {
      const owner = await person(PRIYA);
      const made = await document(owner);
      const first = await DocumentVersionModel.findOne({ documentId: made.id, status: "published" }).lean();
      for (let i = 0; i < 3; i += 1) await copyVersion({ source: first as never, documentId: new Types.ObjectId(made.id), userId: new Types.ObjectId(owner), runId: null, note: "again", parentId: null });
      const { result, reads } = await profiled(() => service.getDocument(owner, made.id));
      assert.equal(result.document.versions.length, 4);
      const listing = reads.filter((read) => read.ns.endsWith(".documentversions") && read.projection);
      assert.ok(listing.length >= 1, "the version list was read");
      for (const read of listing) assert.ok(!read.projection!.content && !read.projection!.facts, `the list asked for ${JSON.stringify(read.projection)}`);
    } },
    { name: "a version saved before the stored fields existed still lists what was left out and whether the profile changed", run: async () => {
      const owner = await person(PRIYA);
      const made = await document(owner);
      const before = (await service.getDocument(owner, made.id)).document;
      await DocumentVersionModel.collection.updateMany({ documentId: new Types.ObjectId(made.id) }, { $unset: { omittedLines: "", factsHash: "" } });
      const after = (await service.getDocument(owner, made.id)).document;
      assert.deepEqual(after.versions.map((item) => item.omitted), before.versions.map((item) => item.omitted));
      assert.equal(after.profileChanged, before.profileChanged);
      await UserModel.collection.updateOne({ _id: new Types.ObjectId(owner) }, { $set: { "profile.profileSummary": "A different summary, written after the version was made." } });
      assert.equal((await service.getDocument(owner, made.id)).document.profileChanged, true, "a changed profile is noticed without the stored fields");
      const stored = await DocumentVersionModel.findOne({ documentId: made.id, status: "published" }).select("omittedLines factsHash").lean();
      assert.equal(stored?.factsHash, undefined, "the old version still has no stored fields");
    } },
    { name: "the version list is answered by one index, with no sort step in memory", run: async () => {
      const owner = await person(PRIYA);
      const made = await document(owner);
      const first = await DocumentVersionModel.findOne({ documentId: made.id, status: "published" }).lean();
      for (let i = 0; i < 3; i += 1) await copyVersion({ source: first as never, documentId: new Types.ObjectId(made.id), userId: new Types.ObjectId(owner), runId: null, note: "again", parentId: null });
      await DocumentVersionModel.createIndexes();
      const plan = (await DocumentVersionModel.find({ userId: new Types.ObjectId(owner), documentId: new Types.ObjectId(made.id), status: "published" }).sort({ n: -1 }).limit(80).explain("executionStats")) as unknown;
      const info = (Array.isArray(plan) ? plan[0] : plan) as { queryPlanner: { winningPlan: unknown }; executionStats: { totalDocsExamined: number; totalKeysExamined: number } };
      const stages = stageNames(info.queryPlanner.winningPlan);
      assert.ok(!stages.includes("SORT"), `the list sorts in memory: ${stages.join(" > ")}`);
      assert.ok(stages.includes("IXSCAN"), `the list does not use an index: ${stages.join(" > ")}`);
      assert.equal(info.executionStats.totalDocsExamined, 4, "only the listed versions are read");
    } },
    { name: "a changed line is printed exactly as typed, and nothing else moves", run: () => {
      const parts = editableParts(content, facts);
      assert.ok(parts.length > 10 && new Set(parts.map((part) => part.id)).size === parts.length);
      assert.ok(!parts.some((part) => ["Harbourline Payments", PRIYA.name].includes(part.text)), "facts are not offered");
      const target = parts.find((part) => part.id === "experience.0.1")!;
      const made = applyEdits(content, facts, [{ id: target.id, text: "  Wrote contract tests\nfor 9 services. " }, { id: "summary", text: parts.find((part) => part.id === "summary")!.text }, { id: "nope.1", text: "x" }])!;
      assert.equal(made.changed, 1, "an unchanged line and an unknown one do not count");
      const lines = made.content.experience[0].bullets.map((item) => item.text);
      assert.deepEqual(lines.slice(1, 3), ["Wrote contract tests", "for 9 services."]);
      assert.equal(lines.length, content.experience[0].bullets.length + 1);
      assert.equal(new Set(made.content.experience[0].bullets.map((item) => item.id)).size, lines.length);
      assert.ok(made.content.experience[0].bullets[1].sourceIds.some((id) => made.facts.stated.some((item) => item.id === id && item.text === "Wrote contract tests")));
      assert.deepEqual(made.content.experience.slice(1), content.experience.slice(1));
      assert.equal(content.experience[0].bullets[1].text, target.text, "the version it came from is untouched");
      assert.equal(applyEdits(content, facts, [{ id: target.id, text: `${target.text} ` }]), null);
      const gone = applyEdits(content, facts, [{ id: target.id, text: "" }, { id: "headline", text: "" }, { id: "skills.0", text: "Rust, Go" }])!;
      assert.equal(namesAMissingLine(gone.content, gone.facts, [{ id: "headline", text: "Lead" }]), true, "a removed line cannot be edited again");
      assert.equal(namesAMissingLine(content, facts, [{ id: "headline", text: "Lead" }]), false);
      assert.equal(namesAMissingLine(content, facts, [{ id: "experience.9.9", text: "x" }]), true);
      assert.equal(gone.content.experience[0].bullets.length, content.experience[0].bullets.length - 1);
      assert.equal(gone.content.showHeadline, false);
      assert.deepEqual(gone.content.skills[0].items, ["Rust", "Go"]);
      const own = applyEdits(letter, facts, [{ id: "greeting", text: "Dear Ms Lee," }, { id: "letter.0", text: "Hello." }])!;
      assert.equal(own.content.letter!.greeting, "Dear Ms Lee,");
      assert.equal(own.content.letter!.paragraphs[0].text, "Hello.");
    } },
    { name: "every line of a two-column page is found where it is printed", run: async () => {
      const made = await renderDesigned({ design: sided, content, facts, maxPages: null });
      const placed = placeParts(editableParts(content, facts), await readPdf(made.pdf));
      assert.deepEqual(placed.filter((part) => !part.spots.length).map((part) => part.id), []);
      const skills = placed.find((part) => part.id === "skills.0")!.spots[0];
      const job = placed.find((part) => part.id === "experience.0.0")!.spots[0];
      assert.ok(skills.left + skills.width < 0.32 && job.left > 0.3, "side panel on the left, jobs on the right");
      for (const spot of placed.flatMap((part) => part.spots)) assert.ok(spot.top >= 0 && spot.top + spot.height <= 1 && spot.height > 0.008 && spot.width > 0.01);
    } },
    { name: "the one-column copy holds the same words, read in order", run: async () => {
      assert.ok(mixesUp(sided));
      const made = await renderPlain({ kind: "resume", design: sided, content, facts });
      await keep("plain", made.pdf);
      assert.equal(made.checks.passed, true, JSON.stringify(made.checks.issues));
      const design = plainDesign(sided, "resume");
      assert.ok(!mixesUp(design) && !hasSideColumns(design.layout!));
      const text = squash((await readPdf(made.pdf)).pages.map((page) => page.text).join("\n"));
      const want = [PRIYA.name, PRIYA.email, ...content.experience.flatMap((item) => [facts.experience.find((fact) => fact.id === item.factId)!.company, ...item.bullets.map((bullet) => bullet.text)]), PRIYA.school, content.skills[0].items[0]].map(squash);
      let at = 0;
      for (const item of want) { const found = text.indexOf(item, at); assert.ok(found >= 0, `${item} is missing or out of order`); at = found; }
      const page = await renderPlain({ kind: "letter", design: { ...sided, layout: readLayout({ rows: [{ columns: [{ width: 60, blocks: ["name", "contact"] }, { blocks: ["date", "greeting", "body", "closing", "signature"] }] }] } as never).layout! }, content: letter, facts });
      assert.equal(page.checks.passed, true, JSON.stringify(page.checks.issues));
      assert.equal(page.checks.pageCount, 1);
    } },
    { name: "the Word file opens and holds every word, for a resume, a letter and Vietnamese", run: async () => {
      const linh = buildSnapshot(LINH as never);
      for (const [doc, who] of [[content, facts], [letter, facts], [verbatimContent("resume", linh), linh]] as Array<[ContentDoc, FactSnapshot]>) {
        const file = await buildDocx(sided, doc, who);
        if (process.env.KEEP) writeFileSync(`${process.env.KEEP}/${doc.kind}-${who.name.slice(0, 5)}.docx`, file);
        const { value } = await mammoth.extractRawText({ buffer: file });
        const text = squash(value);
        assert.ok(text.includes(squash(who.name)));
        for (const part of editableParts(doc, who)) assert.ok(text.includes(squash(part.text)), part.id);
        const { value: html, messages } = await mammoth.convertToHtml({ buffer: file });
        assert.deepEqual(messages.filter((item) => item.type === "error"), []);
        if (doc.kind === "resume") assert.match(html, /<h1>.*<\/h1>[\s\S]*<li>/, "real headings and lists");
      }
      const odd = applyEdits(content, facts, [{ id: "summary", text: "R&D <b>\"lead\"</b> \u0007done" }])!;
      const { value } = await mammoth.extractRawText({ buffer: await buildDocx(sided, odd.content, odd.facts) });
      assert.match(value, /R&D <b>"lead"<\/b> done/);
    } },
    { name: "a photo is drawn again from its pixels, and junk is refused before it is opened", run: async () => {
      assert.deepEqual(pictureSize(PNG()), { width: 600, height: 800, type: "png" });
      const jpeg = await picture().encode("jpeg", 90);
      assert.deepEqual(pictureSize(jpeg), { width: 600, height: 800, type: "jpeg" });
      const huge = Buffer.from(PNG()); huge.writeUInt32BE(40_000, 16);
      for (const bad of [Buffer.alloc(0), Buffer.from("<svg/>"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), Buffer.concat([jpeg.subarray(0, 40)]), huge, Buffer.from("%PDF-1.7")]) assert.equal(await redraw(bad, 500, "jpeg"), null);
      const secret = Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, 0, 18]), Buffer.from("Exif GPS SECRET1"), jpeg.subarray(2)]);
      assert.equal(await savePhoto(ann, secret), true);
      const kept = (await readPhoto(ann))!;
      assert.ok(!kept.includes("SECRET1"), "what was hidden in the file is gone");
      assert.equal(await savePhoto(ann, picture(900, 1200).toBuffer("image/png")), true);
      assert.equal(await DocumentPhotoModel.countDocuments({ userId: ann }), 1, "one photo per person");
      assert.equal(await savePhoto(ann, picture(80, 80).toBuffer("image/png")), false);
      assert.equal(await readPhoto(ben), null);
      assert.equal(await photoFor(sided, new Types.ObjectId(ann)), undefined, "a page without a place for it never loads it");
    } },
    { name: "a background colour is confirmed from the plan, whatever a model says it sees", run: () => {
      const dark = { layout: { background: "#000000", rows: [], shapes: [], headings: {} } } as unknown as Design;
      assert.deepEqual(checkAsk("black background", dark, null), { ok: true });
      assert.equal(checkAsk("white background", dark, null), null, "a mismatch is left to the look at the page");
      assert.equal(checkAsk("black background behind the sidebar only", dark, null), null);
    } },
    { name: "a photo is placed only when it is asked for, and only when there is one", run: async () => {
      const plan = async (asked: string, photo: boolean, layout: object = SIDE, current: Design | null = null) => {
        const { design } = await designPage(fakeDeps({ design: layout }).deps, { current, kind: "resume", brief: { intent: "style", styleRequest: asked, asks: [asked], wants: {}, contentRequest: "" } as never, job: { jobTitle: "", company: "", jobText: "" }, facts, content, feedback: [], photo });
        return { design, photo: findBlock(design.layout!, "photo"), initials: findBlock(design.layout!, "monogram") };
      };
      const WITH = { ...SIDE, rows: [{ columns: [{ ...SIDE.rows[0].columns[0], blocks: [{ type: "photo", size: 40 }, ...SIDE.rows[0].columns[0].blocks] }, SIDE.rows[0].columns[1]] }] };
      assert.ok((await plan("navy sidebar with my photo at the top", true, WITH)).photo);
      const forgotten = await plan("put my headshot in a circle", true);
      assert.ok(forgotten.photo, "a plan that forgets it still gets it");
      assert.equal(checkAsk("photo in a circle", forgotten.design, null), null, "the page is looked at");
      const none = await plan("navy sidebar with my photo", false, WITH);
      assert.ok(!none.photo && none.initials);
      assert.match(checkAsk("my photo in the sidebar", none.design, null)!.why!, /no photo.*initials.*Photo button/);
      assert.ok(!(await plan("navy sidebar", true, WITH)).photo, "nobody asked");
      const again = await plan("make it green", true, WITH, forgotten.design);
      assert.ok(again.photo, "a later change keeps it");
      assert.ok(!(await plan("remove the photo", true, WITH, forgotten.design)).photo);
      const narrow = settlePhoto(readLayout({ rows: [{ blocks: ["name", "headline", "contact"] }, { blocks: ["experience"] }] } as never).layout!, "show", true);
      const url = await photoUrl(new Types.ObjectId(ann));
      for (const [name, layout] of [["photo-side", forgotten.design.layout!], ["photo-top", narrow]] as const) {
        const made = await renderDesigned({ design: { ...sided, layout }, content, facts, maxPages: null, photo: url });
        await keep(name, made.pdf);
        assert.equal(made.checks.passed, true, JSON.stringify(made.checks.issues));
        assert.ok(made.pdf.includes("/DCTDecode"), "the photo is in the file");
        // Looked at as a picture: the photo's own background shows in a circle, so it covers about as much as one, and is as tall as it is wide.
        const { width, pixels } = (await redraw(made.images[0].png, 1_754, "png"))!;
        const hit: Array<[number, number]> = [];
        for (let y = 0; y < 330; y += 2) for (let x = name === "photo-side" ? 0 : 900; x < (name === "photo-side" ? 380 : width); x += 2) { const i = (y * width + x) * 4; if ([[0xc9, 0xd6, 0xdf], [0x3b, 0x5b, 0x8c], [0xd9, 0xa6, 0x79]].some((want) => want.every((value, k) => Math.abs(value - pixels[i + k]) < 8))) hit.push([x, y]); }
        const [wide, tall] = [0, 1].map((k) => Math.max(...hit.map((item) => item[k])) - Math.min(...hit.map((item) => item[k])));
        assert.ok(Math.abs(wide - tall) < 8, `${name}: ${wide} by ${tall}`);
        assert.ok(Math.abs((hit.length * 4) / (wide * tall) - Math.PI / 4) < 0.05, `${name} is not round`);
      }
      const missing = await renderDesigned({ design: forgotten.design, content, facts, maxPages: null });
      assert.equal(missing.checks.passed, true);
      assert.ok(!missing.pdf.includes("/DCTDecode"));
    } },
    { name: "the look of a picture becomes words, with colours that were measured", run: async () => {
      const canvas = createCanvas(600, 848); const c = canvas.getContext("2d");
      c.fillStyle = "#ffffff"; c.fillRect(0, 0, 600, 848); c.fillStyle = "#1b2a4e"; c.fillRect(0, 0, 180, 848); c.fillStyle = "#d9640a"; c.fillRect(200, 40, 300, 30);
      const page = canvas.toBuffer("image/png");
      const colours = mainColours((await redraw(page, 600, "png"))!.pixels);
      assert.deepEqual(colours.map((item) => item.hex), ["#ffffff", "#1b2a4e", "#d9640a"]);
      const drawn = (await redraw(page, 600, "png"))!;
      const [panel, ...others] = solidAreas(drawn, ["#1b2a4e", "#d9640a"]);
      assert.deepEqual(panel, { hex: "#1b2a4e", left: 0, right: 29, top: 0, bottom: 100 });
      assert.equal(others.length, 1);
      let asked = "";
      const { deps } = fakeDeps({ look: (request) => { asked = request.prompt; assert.equal(request.images?.length, 1); return { page: true, look: "Set a navy (#1b2a4e) panel on the left, 30% of the page wide, with an orange bar beside the name." }; } });
      assert.match(await describeLook(page, undefined, deps), /^Set a navy/);
      assert.match(asked, /#1b2a4e \(30% of the page\)[\s\S]*#1b2a4e fills from 0% to 29% across and from 0% to 100% down/);
      const { pdf } = await renderDesigned({ design: sided, content, facts, maxPages: null });
      assert.match(await describeLook(pdf, undefined, deps), /navy/, "a PDF works too");
      await assert.rejects(describeLook(Buffer.from("hello"), undefined, deps), LookError);
      await assert.rejects(describeLook(Buffer.from("%PDF-1.4 broken"), undefined, deps), LookError);
      await assert.rejects(describeLook(page, undefined, fakeDeps({ look: new Error("down") }).deps), LookError);
    } },
    { name: "changing words by hand saves a version, and refuses strangers, stale pages and a busy document", run: async () => {
      const doc = await document(ann);
      const first = doc.currentVersionId!;
      const { parts } = await service.getWords(ann, doc.id, first);
      const target = parts.find((part) => part.id === "experience.0.0")!;
      assert.ok(target.spots.length);
      await refuses(service.getWords(ben, doc.id, first), 404);
      await refuses(service.editWords(ben, doc.id, first, [{ id: target.id, text: "Mine now" }]), 404);
      assert.equal((await service.editWords(ann, doc.id, first, [{ id: target.id, text: target.text }])).n, 1, "no change, no version");
      await refuses(service.editWords(ann, doc.id, first, [{ id: target.id, text: "Smile \u0E2A\u0E27\u0E31\u0E2A\u0E14\u0E35" }]), 422, /cannot be printed/);
      const made = await service.editWords(ann, doc.id, first, [{ id: target.id, text: "Rebuilt settlement end to end." }]);
      assert.equal(made.n, 2);
      const { document: now } = await service.getDocument(ann, doc.id);
      assert.equal(now.busy, false);
      assert.equal(now.versions[0].note, "One line changed by hand");
      const { pdf } = await service.getPdf(ann, doc.id, made.versionId);
      assert.ok((await readPdf(pdf)).pages[0].text.includes("Rebuilt settlement end to end."));
      await refuses(service.editWords(ann, doc.id, first, [{ id: target.id, text: "Older page" }]), 409, /newer version/);
      const { runId } = await service.startTurn(ann, doc.id, "make it green");
      await refuses(service.editWords(ann, doc.id, made.versionId, [{ id: target.id, text: "Too soon" }]), 409, /current change/);
      await service.cancelRun(ann, doc.id, runId);
      const long = await service.editWords(ann, doc.id, made.versionId, Array.from({ length: 4 }, (_, i) => ({ id: `experience.0.${i}`, text: "Wrote a long line about the work that was done there. ".repeat(10) })));
      assert.equal(long.n, 3, "a longer page is still saved");
      // A version printed in the basic layout can lose lines, and the hand edit has to say so.
      const stored = (await DocumentVersionModel.findById(long.versionId).lean())!;
      const { content, facts } = stored as unknown as { content: ContentDoc; facts: FactSnapshot };
      const fact = facts.experience.find((item) => item.id === content.experience[0].factId)!;
      const history = Array.from({ length: 14 }, (_, i) => i);
      await DocumentVersionModel.updateOne({ _id: long.versionId }, { $set: {
        engine: "basic",
        "facts.experience": history.map((i) => ({ ...fact, id: `many${i}`, company: `Employer ${i + 1}` })),
        "content.experience": history.map((i) => ({ factId: `many${i}`, bullets: content.experience[0].bullets.map((block, j) => ({ ...block, id: `many${i}-${j}` })) })),
      } });
      const overfull = await service.editWords(ann, doc.id, long.versionId, [{ id: "experience.0.0", text: "Led the settlement rebuild." }]);
      const cut = (await service.getDocument(ann, doc.id)).document.versions.find((item) => item.id === overfull.versionId)!;
      assert.equal(cut.engine, "basic");
      assert.ok(cut.warnings.some((warning) => /did not fit|trimmed|cut off/.test(warning)), JSON.stringify(cut.warnings));
    } },
    { name: "a resume with side columns goes to a form in one column, and is made only once", run: async () => {
      const doc = await document(ann, "resume", sided);
      const saved = (await DocumentVersionModel.findById(doc.currentVersionId).lean())!;
      assert.ok(mixesUp(saved.design as Design));
      const locked = await lockResume(ann, doc.id, {});
      assert.match(locked.note, /so a one-column copy with the same words is attached/);
      const text = squash((await readPdf(locked.resumePdf!)).pages.map((page) => page.text).join(""));
      assert.ok(text.indexOf(squash("Harbourline Payments")) < text.indexOf("terraform"), "the career reads first");
      const again = await DocumentVersionModel.findById(saved._id).lean();
      assert.ok(again!.plainPdf);
      const never = async () => { throw new Error("printed twice"); };
      assert.ok((await plainCopy(again as never, never as never)).equals(locked.resumePdf!));
      const { file, filename } = await service.getCopy(ann, doc.id, doc.currentVersionId!, "docx");
      assert.ok(file.subarray(0, 2).toString() === "PK" && /^Priya Raman - Resume\.docx$/.test(filename), filename);
      await refuses(service.getCopy(ben, doc.id, doc.currentVersionId!, "plain"), 404);
      const one = await document(ann);
      const straight = await lockResume(ann, one.id, {});
      if (!mixesUp((await DocumentVersionModel.findById(one.currentVersionId).lean())!.design as Design)) assert.equal(straight.note, "");
      await deletePhoto(ann);
      assert.equal(await readPhoto(ann), null);
    } },
  ]);
  await mongoose.disconnect();
})();
