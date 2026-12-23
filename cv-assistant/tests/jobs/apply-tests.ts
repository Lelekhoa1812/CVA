/** "Apply for me" on a tracked job. Needs TEST_MONGO_URI. No AI, no job board: pages are answered from a list. Run with node -r tsconfig-paths/register -r sucrase/register/ts */
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { runAll, setup, type Who } from "./harness";

const ADVERT = `<html><body><h1>Engineer</h1><p>${"We are hiring an engineer to build and run our services with TypeScript and MongoDB. ".repeat(12)}</p><a>Apply now</a></body></html>`;
const PROFILE = { experiences: [{ role: "Software Engineer", companyName: "Initech", timeFrom: "2020", timeTo: "2025", description: "Built services in TypeScript" }], skills: "TypeScript" };

async function main() {
  const t = await setup("b_apply_tests");
  const route = await import("../../src/app/api/jobs/[id]/apply/route");
  const one = await import("../../src/app/api/jobs/[id]/route");
  const list = await import("../../src/app/api/jobs/route");
  const run = await import("../../src/app/api/auto-apply/session/[id]/run/route");
  const tracker = await import("../../src/lib/jobs/tracker");
  const ledger = await import("../../src/lib/auto-apply/submission-ledger");
  const { recordAppliedByUser } = await import("../../src/lib/auto-apply/applied");
  const { autoSelect } = await import("../../src/lib/auto-apply/engine");
  const { createSessionWithSnapshot } = await import("../../src/lib/auto-apply/persistence");
  const { autoApplyFiltersSchema } = await import("../../src/lib/auto-apply/types");
  const { applyForTrackedJob } = await import("../../src/lib/auto-apply/tracked-job");
  const { AutoApplySessionModel } = await import("../../src/lib/models/AutoApplySession");
  const { AutoApplyJobCandidateModel } = await import("../../src/lib/models/AutoApplyJobCandidate");
  const { AutoApplyApplicationDraftModel } = await import("../../src/lib/models/AutoApplyApplicationDraft");
  const { ApplicationSubmissionModel } = await import("../../src/lib/models/ApplicationSubmission");
  const { JobLeadModel } = await import("../../src/lib/models/JobLead");

  let n = 0;
  const track = async (who: Who, extra: Record<string, unknown> = {}) => {
    n += 1;
    const url = `https://careers.acme${n}.example/jobs/${n}`;
    t.pages.set(url, { body: ADVERT });
    return (await tracker.trackJob(who.id, { title: `Engineer ${n}`, company: `Acme ${n}`, location: "Melbourne", url, ...extra } as never)).job!;
  };
  const apply = (who: Who | null, id: unknown, body: unknown = {}) => t.call(route.POST, who, { id: String(id), body });
  const stage = async (id: unknown) => (await JobLeadModel.findById(id as string).lean())!.track!.stage;
  const search = (who: Who, filters: Record<string, unknown> = {}) => createSessionWithSnapshot({ userId: who.id, mode: "manual_curate", prompt: "Engineer", filters: autoApplyFiltersSchema.parse(filters), selectedGroundTruthIds: [], allowFullResumeContext: false });
  const found = (who: Who, sessionId: unknown, url: string, extra: Record<string, unknown> = {}) => AutoApplyJobCandidateModel.create({ userId: who.id, sessionId, dedupeKey: `found-${n += 1}`, title: "Engineer", company: "Acme", url, applyUrl: url, status: "shortlisted", fitScore: 90, ...extra } as never);
  const people = new Map<string, Who>();
  // A new person for each test, so the per-person limit and earlier jobs never decide a result.
  const person = async (name: string) => { const who = await t.person(name, PROFILE); people.set(name, who); return who; };

  await runAll([
    ["a tracked job is prepared with the person's last settings, in one session, and the tracker shows it", async () => {
      const ann = await person("ann");
      const last = await search(ann, { applicationLimit: 3, autoApproveMinFit: 0, applyMode: "agent_check", location: "Perth" });
      const job = await track(ann);
      const started = await apply(ann, job._id);
      assert.equal(started.status, 200, started.raw);
      const session = (await AutoApplySessionModel.findById(started.json.sessionId).lean())!;
      assert.equal(String(session.leadId), String(job._id));
      assert.equal(session.mode, last.mode);
      assert.equal((session.filters as { applyMode: string }).applyMode, "agent_check");
      // "searching" would let the sweep carry a dead run on as a whole search.
      assert.equal(session.run?.phase, "preparing");
      await t.runLater();
      const candidate = (await AutoApplyJobCandidateModel.findById(started.json.jobId).lean())!;
      assert.ok(["prepared", "needs_input"].includes(candidate.status), `${candidate.status} ${candidate.lastError}`);
      assert.ok(await AutoApplyApplicationDraftModel.exists({ jobCandidateId: candidate._id, userId: ann.id }));
      const shown = await t.call(one.GET, ann, { id: String(job._id) });
      assert.deepEqual([shown.json.application.jobId, shown.json.application.status], [started.json.jobId, candidate.status]);
      assert.equal((await t.call(list.GET, ann)).json.jobs[0].application.sessionId, started.json.sessionId);
      // Nothing was approved or sent by asking for it.
      assert.equal(await ApplicationSubmissionModel.countDocuments({ userId: ann.id }), 0);
      const again = await apply(ann, job._id);
      assert.deepEqual([again.json.sessionId, again.json.jobId], [started.json.sessionId, started.json.jobId]);
      assert.equal(t.later.length, 0);
      assert.equal(await AutoApplyJobCandidateModel.countDocuments({ userId: ann.id }), 1);
      // Sending it moves the tracker on and records the resume; the job stays one application.
      await recordAppliedByUser(ann.id, candidate as never);
      const lead = (await JobLeadModel.findById(job._id).lean())!;
      assert.equal(lead.track!.stage, "applied");
      const draft = (await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: candidate._id }).lean())!;
      assert.deepEqual({ ...lead.track!.resume }, { name: draft.resumeName, hash: draft.resumeHash });
      assert.equal(await JobLeadModel.countDocuments({ userId: ann.id }), 1);
      await tracker.untrackApplied(ann.id, (await AutoApplyJobCandidateModel.findById(candidate._id).lean()) as never);
      assert.equal(await stage(job._id), "saved");
    }],
    ["pressing twice at the same moment makes one session and one application", async () => {
      const bea = await person("bea");
      const job = await track(bea);
      const results = await Promise.all([apply(bea, job._id), apply(bea, job._id), apply(bea, job._id)]);
      assert.deepEqual(results.map((result) => result.status), [200, 200, 200]);
      assert.equal(new Set(results.map((result) => result.json.jobId)).size, 1);
      assert.equal(t.later.length, 1);
      await t.runLater();
      assert.equal(await AutoApplySessionModel.countDocuments({ userId: bea.id }), 1);
      assert.equal(await AutoApplyJobCandidateModel.countDocuments({ userId: bea.id }), 1);
      const candidate = (await AutoApplyJobCandidateModel.findOne({ userId: bea.id }).lean())!;
      assert.equal(candidate.attempts, 1);
    }],
    ["a job a search already found is continued there, not started again", async () => {
      const cat = await person("cat");
      const job = await track(cat);
      const session = await search(cat);
      const known = await found(cat, session._id, `${job.listingUrl}?utm_source=seek`);
      const other = await found(cat, session._id, "https://careers.other.example/jobs/9", { status: "selected" });
      const started = await apply(cat, job._id);
      assert.deepEqual([started.json.sessionId, started.json.jobId], [String(session._id), String(known._id)]);
      await t.runLater();
      assert.equal(await AutoApplySessionModel.countDocuments({ userId: cat.id }), 1);
      assert.equal(await AutoApplyJobCandidateModel.countDocuments({ userId: cat.id }), 2);
      assert.ok(["prepared", "needs_input"].includes((await AutoApplyJobCandidateModel.findById(known._id).lean())!.status));
      // Only the job that was asked for is written.
      assert.equal((await AutoApplyJobCandidateModel.findById(other._id).lean())!.status, "selected");
    }],
    ["the same job by both paths goes out once: the second is refused at the ledger", async () => {
      const dee = await person("dee");
      const job = await track(dee);
      const started = await apply(dee, job._id);
      await t.runLater();
      const mine = (await AutoApplyJobCandidateModel.findById(started.json.jobId).lean())!;
      const session = await search(dee, { applicationLimit: 5 });
      const copy = await found(dee, session._id, `${job.listingUrl}?utm_source=x`, { title: "Other wording" });
      const fresh = await found(dee, session._id, "https://careers.fresh.example/jobs/2", { title: "Fresh" });
      assert.equal(await autoSelect(String(session._id), 5, dee.id), 1);
      assert.equal((await AutoApplyJobCandidateModel.findById(copy._id).lean())!.status, "shortlisted");
      assert.equal((await AutoApplyJobCandidateModel.findById(fresh._id).lean())!.status, "selected");
      const claims = await Promise.all([mine, copy].map((entry) => ledger.claimSubmission({ userId: dee.id, job: entry as never, payloadHash: "h" })));
      assert.equal(claims.filter((claim) => claim.ok).length, 1);
      assert.equal(await ApplicationSubmissionModel.countDocuments({ userId: dee.id }), 1);
    }],
    ["a job already applied for is refused, whether the tracker or the ledger knows", async () => {
      const eli = await person("eli");
      const byHand = await track(eli, { stage: "applied" });
      const refused = await apply(eli, byHand._id);
      assert.deepEqual([refused.status, refused.json.code], [409, "applied"]);
      // Found again by a search, it is still known to be applied for.
      const session = await search(eli);
      const copy = await found(eli, session._id, `${byHand.listingUrl}?utm_source=x`, { title: "Other wording" });
      assert.equal((await ledger.claimSubmission({ userId: eli.id, job: copy as never, payloadHash: "h" })).ok, false);
      const sent = await track(eli);
      await ledger.recordUserSubmission(eli.id, { _id: new Types.ObjectId(), applyUrl: sent.listingUrl, title: "x", company: "y" });
      assert.deepEqual([(await apply(eli, sent._id)).json.code, t.later.length], ["applied", 0]);
      const left = await track(eli, { stage: "withdrawn" });
      assert.equal((await apply(eli, left._id)).json.code, "withdrawn");
    }],
    ["another person's job is refused, and nothing is made", async () => {
      const [fay, gus] = [await person("fay"), await person("gus")];
      const job = await track(fay);
      assert.equal((await apply(gus, job._id)).status, 404);
      assert.equal((await apply(null, job._id)).status, 401);
      assert.equal((await apply(gus, "not-an-id")).status, 404);
      // The same posting in another account's search is not joined either.
      const theirs = await found(gus, (await search(gus))._id, job.listingUrl!, { leadId: job._id });
      const mine = await apply(fay, job._id);
      assert.equal(mine.status, 200);
      assert.notEqual(mine.json.jobId, String(theirs._id));
      await t.runLater();
      assert.equal((await AutoApplyJobCandidateModel.findById(theirs._id).lean())!.status, "shortlisted");
      assert.equal(await AutoApplySessionModel.countDocuments({ userId: gus.id }), 1);
    }],
    ["no usable link says so and makes nothing; adding one makes it work", async () => {
      const hal = await person("hal");
      const job = await track(hal, { url: "" });
      const refused = await apply(hal, job._id);
      assert.deepEqual([refused.status, refused.json.code], [422, "no_link"]);
      assert.match(refused.json.error, /no link.*tailor your resume and write a letter/);
      const inside = await JobLeadModel.create({ userId: hal.id, title: "Inside", dedupeKey: "inside", listingUrl: "http://169.254.169.254/latest", applicationUrl: "http://localhost:3000/x", track: { stage: "saved" } } as never);
      const asked = t.asked.length;
      assert.equal((await apply(hal, inside._id)).json.code, "no_link");
      assert.equal(t.asked.length, asked);
      assert.equal(await AutoApplySessionModel.countDocuments({ userId: hal.id }), 0);
      const patch = (applicationUrl: string) => t.call(one.PATCH, hal, { id: String(job._id), body: { applicationUrl }, method: "PATCH" });
      for (const bad of ["", "acme", "javascript:alert(1)", "http://127.0.0.1/"]) assert.equal((await patch(bad)).status, 400, bad);
      t.pages.set("https://careers.hal.example/1", { body: ADVERT });
      assert.equal((await patch("https://careers.hal.example/1")).status, 200);
      assert.equal((await apply(hal, job._id)).status, 200);
      await t.runLater();
    }],
    ["a closed advert stops until the person says to go on; an unreadable one does not", async () => {
      const ida = await person("ida");
      const job = await track(ida);
      t.pages.set(job.listingUrl!, { body: "<p>This job has expired</p>" });
      assert.deepEqual([(await apply(ida, job._id)).json.code, t.later.length], ["closed", 0]);
      assert.equal((await apply(ida, job._id, { anyway: true })).status, 200);
      await t.runLater();
      const blocked = await track(ida);
      t.pages.set(blocked.listingUrl!, { status: 403, body: "Forbidden" });
      assert.equal((await apply(ida, blocked._id)).status, 200);
      await t.runLater();
    }],
    ["an empty profile is sent to fill it in first", async () => {
      const jan = await t.person("jan", { name: "" });
      const refused = await apply(jan, (await track(jan))._id);
      assert.deepEqual([refused.status, refused.json.code], [422, "profile"]);
    }],
    ["a session made for one job never turns into a search", async () => {
      const kim = await person("kim");
      const started = await apply(kim, (await track(kim))._id);
      await t.runLater();
      const answer = await t.call(run.POST, kim, { id: started.json.sessionId, body: {} });
      assert.equal(answer.status, 400);
      assert.equal(t.later.length, 0);
    }],
    ["a failed application can be started again from the job", async () => {
      const lee = await person("lee");
      const job = await track(lee);
      const first = await apply(lee, job._id);
      t.later.length = 0; // the server died before it wrote anything
      await AutoApplyJobCandidateModel.updateOne({ _id: first.json.jobId }, { $set: { status: "failed" } });
      await AutoApplySessionModel.updateOne({ _id: first.json.sessionId }, { $set: { "run.phase": "idle" } });
      const again = await applyForTrackedJob(lee.id, String(job._id));
      assert.ok(again?.ok && again.work && again.jobId === first.json.jobId);
      await again.work();
      assert.ok(["prepared", "needs_input"].includes((await AutoApplyJobCandidateModel.findById(first.json.jobId).lean())!.status));
    }],
  ], t.finish);
}
void main();
