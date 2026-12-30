/** Account export, deleting an Auto Apply search, and stage changes that race. Against a disposable MongoDB on this machine (TEST_MONGO_URI). No model is called. */
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { setup } from "./harness";

const oid = () => new mongoose.Types.ObjectId();

async function main() {
  const { person, call, finish } = await setup("cva_job_repairs_test");
  try {
    const { AutoApplyApplicationDraftModel } = await import("../../src/lib/models/AutoApplyApplicationDraft");
    const { AutoApplyJobCandidateModel } = await import("../../src/lib/models/AutoApplyJobCandidate");
    const { AutoApplySessionModel } = await import("../../src/lib/models/AutoApplySession");
    const { JobLeadModel } = await import("../../src/lib/models/JobLead");
    const exporter = await import("../../src/app/api/account/export/route");
    const one = await import("../../src/app/api/jobs/[id]/route");
    const { deleteAutoApplySession } = await import("../../src/lib/auto-apply/delete-session");
    const { PREPARE_LOCK_MS } = await import("../../src/lib/auto-apply/state");
    const { RUNNING_STALE_MS } = await import("../../src/lib/auto-apply/worker");

    const failures: string[] = [];
    const section = async (name: string, run: () => unknown) => { try { await run(); } catch (error) { failures.push(name); console.error(`FAIL ${name}\n`, error instanceof Error ? error.message : error); } };

    // 1. Export: a stored draft resume is included as base64; other files keep their placeholder; hidden fields stay out.
    await section("account export includes draft resume PDFs", async () => {
      const owner = await person("export-owner");
      const pdf = Buffer.from("%PDF-1.4 draft resume bytes");
      const sessionId = oid();
      const candidateId = oid();
      await AutoApplyApplicationDraftModel.collection.insertMany([
        { userId: new mongoose.Types.ObjectId(owner.id), sessionId, jobCandidateId: candidateId, resumePdf: pdf, resumeHash: "h", finalReviewStatus: "ready" },
        { userId: new mongoose.Types.ObjectId(owner.id), sessionId, jobCandidateId: oid(), resumePdf: null, resumeHash: "" },
      ]);
      const { AutoApplyUploadedFileModel } = await import("../../src/lib/models/AutoApplyUploadedFile");
      await AutoApplyUploadedFileModel.collection.insertOne({ userId: new mongoose.Types.ObjectId(owner.id), sessionId, data: Buffer.from("upload") });
      const file = await call(exporter.GET, owner);
      assert.equal(file.status, 200);
      const drafts = file.json.AutoApplyApplicationDraft;
      assert.equal(drafts.length, 2);
      const withPdf = drafts.find((draft: { resumeHash: string }) => draft.resumeHash === "h");
      assert.deepEqual(withPdf.resumePdf, { base64: pdf.toString("base64"), type: "application/pdf" });
      assert.equal(drafts.find((draft: { resumeHash: string }) => draft.resumeHash === "").resumePdf, null);
      assert.equal(file.json.AutoApplyUploadedFile[0].data, "[file: download it from the app]");
      assert.ok(!/passwordHash|sessionVersion/.test(file.raw), "the export never carries hidden account fields");
      console.log("PASS the account export includes a stored draft resume as base64 and keeps other files as placeholders");
    });

    // 2. Deleting a search: a stale 'preparing' or 'running' row is not busy; a fresh one still blocks deletion.
    await section("deleting a search ignores stale work", async () => {
      const owner = await person("delete-owner");
      const userId = new mongoose.Types.ObjectId(owner.id);
      const now = Date.now();
      const stale = new Date(now - 10 * 60_000);
      const fresh = new Date(now - 1_000);
      const session = async (rows: Array<Record<string, unknown>>) => {
        const sessionId = oid();
        await AutoApplySessionModel.collection.insertOne({ _id: sessionId, userId, status: "running", run: { phase: "" }, createdAt: new Date() });
        await AutoApplyJobCandidateModel.collection.insertMany(rows.map((row, index) => ({ userId, sessionId, jobId: `job-${index}`, dedupeKey: `d-${index}`, status: "selected", ...row })));
        return String(sessionId);
      };
      assert.ok(PREPARE_LOCK_MS > 0 && RUNNING_STALE_MS > 0);
      assert.equal(await deleteAutoApplySession(owner.id, String(oid())), "missing");
      assert.equal(await deleteAutoApplySession(owner.id, await session([{ status: "preparing", preparingStartedAt: stale }])), "deleted", "a preparing row whose worker died is not busy");
      assert.equal(await deleteAutoApplySession(owner.id, await session([{ status: "preparing", preparingStartedAt: null }])), "deleted", "a preparing row with no lock is not busy");
      assert.equal(await deleteAutoApplySession(owner.id, await session([{ agent: { running: true, at: stale } }])), "deleted", "an agent run that went silent is not busy");
      assert.equal(await deleteAutoApplySession(owner.id, await session([{ status: "preparing", preparingStartedAt: fresh }])), "busy", "a fresh preparing row still blocks deletion");
      assert.equal(await deleteAutoApplySession(owner.id, await session([{ agent: { running: true, at: fresh } }])), "busy", "a genuinely running agent still blocks deletion");
      assert.equal(await deleteAutoApplySession(owner.id, await session([{ agent: { running: true } }])), "busy", "a running agent with no timestamp is not proven dead, so it still blocks deletion");
      console.log("PASS a search is busy only while its preparing or agent run is fresh, so a dead worker no longer blocks deletion");
    });

    // 3. Stage race: the stage moves between the read and the write. The move is kept once, the new stage is recorded once, and nothing is dropped.
    await section("racing stage changes keep history", async () => {
      const owner = await person("race-owner");
      const userId = new mongoose.Types.ObjectId(owner.id);
      const at = new Date("2026-12-01T00:00:00Z");
      const { insertedId } = await JobLeadModel.collection.insertOne({ userId, dedupeKey: "race-1", title: "Ranger", source: "manual", track: { stage: "applied", appliedAt: at, history: [{ stage: "applied", at }] } });
      const id = String(insertedId);
      const raceTo = async (stage: string) => JobLeadModel.collection.updateOne({ _id: insertedId, "track.stage": { $ne: stage } }, { $set: { "track.stage": stage }, $push: { "track.history": { stage, at: new Date() } } });
      const original = JobLeadModel.findOneAndUpdate.bind(JobLeadModel);
      let writes = 0;
      const writeRaces = (moves: string[]) => {
        (JobLeadModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = async (...args: unknown[]) => {
          const move = moves[writes++];
          if (move) await raceTo(move);
          return (original as (...a: unknown[]) => unknown)(...args);
        };
      };
      try {
        writeRaces(["interview"]);
        const once = await call(one.PATCH, owner, { body: { stage: "offer" }, id, method: "PATCH" });
        assert.equal(once.status, 200);
        const row = await JobLeadModel.collection.findOne({ _id: insertedId });
        assert.equal(row!.track.stage, "offer");
        assert.deepEqual(row!.track.history.map((entry: { stage: string }) => entry.stage), ["applied", "interview", "offer"], "the race's move is kept and the new move is recorded once");

        writes = 0;
        writeRaces(["withdrawn", "rejected", "interview"]);
        const giveUp = await call(one.PATCH, owner, { body: { stage: "saved" }, id, method: "PATCH" });
        assert.equal(giveUp.status, 409, "when every attempt is raced, the person is told to try again rather than losing the history");
        const after = await JobLeadModel.collection.findOne({ _id: insertedId });
        assert.equal(after!.track.stage, "interview", "the last race's move stands and the refused change is not written");
        assert.deepEqual(after!.track.history.map((entry: { stage: string }) => entry.stage), ["applied", "interview", "offer", "withdrawn", "rejected", "interview"], "each move appears exactly once and nothing is duplicated");
      } finally {
        (JobLeadModel as unknown as { findOneAndUpdate: unknown }).findOneAndUpdate = original;
      }
      console.log("PASS a stage change that races another is recomputed on fresh data, keeps the other move, and never drops history");
    });
    if (failures.length) { console.error(`${failures.length} section(s) failed: ${failures.join("; ")}`); process.exitCode = 1; }
    else console.log("ok repairs-tests");
  } finally {
    await finish();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
