/** The scheduled sweep: who may call it, and what it does with work that stopped. No model, job board or browser is called. Run with `npm run test:cron`. */
import assert from "node:assert/strict";
import { Types } from "mongoose";
import { call, later, person, runSuite, openDatabase } from "./setup";

async function main() {
  await openDatabase("c_cron");
  const { GET } = await import("../../src/app/api/cron/sweep/route");
  const { isCronRequest } = await import("../../src/lib/cron/auth");
  const { sweep } = await import("../../src/lib/cron/sweep");
  const { pokeSweep } = await import("../../src/lib/cron/poke");
  const documents = await import("../../src/lib/documents/sweep");
  const auto = await import("../../src/lib/auto-apply/sweep");
  const { advanceRun } = await import("../../src/lib/documents/run");
  const service = await import("../../src/lib/documents/service");
  const { fakeDeps } = await import("../documents/fake-deps");
  const { ChromiumUnavailable } = await import("../../src/lib/documents/browser");
  const { DocumentRunModel } = await import("../../src/lib/models/DocumentRun");
  const { CareerDocumentModel } = await import("../../src/lib/models/CareerDocument");
  const { DocumentVersionModel } = await import("../../src/lib/models/DocumentVersion");
  const { AutoApplySessionModel } = await import("../../src/lib/models/AutoApplySession");
  const { AutoApplyJobCandidateModel } = await import("../../src/lib/models/AutoApplyJobCandidate");

  const ann = await person("ann", { name: "Ann Lee", email: "ann@example.com", summary: "Engineer.", skills: "Python", experiences: [{ companyName: "Acme", role: "Engineer", timeFrom: "2020", timeTo: "Present", description: "Built data pipelines in Python." }] });
  const SECRET = "test-cron-secret-0123456789";
  const ago = (ms: number) => new Date(Date.now() - ms);
  const minutes = 60_000;

  let advanced: string[] = [];
  let pokes = 0;
  const idle = { advance: async (id: string) => { advanced.push(id); }, carryOn: async () => undefined, alerts: async () => ({ checked: 0, found: 0 }), poke: async () => { pokes += 1; } };
  const reset = async () => { advanced = []; pokes = 0; later.length = 0; await Promise.all([DocumentRunModel, CareerDocumentModel, DocumentVersionModel, AutoApplySessionModel, AutoApplyJobCandidateModel].map((model) => (model as typeof DocumentRunModel).deleteMany({}))); };
  const documentRun = async (set: object = {}) => {
    const { runId, id } = await service.createDocument(ann.id, { kind: "resume" });
    await DocumentRunModel.collection.updateOne({ _id: new Types.ObjectId(runId) }, { $set: set });
    return { runId, id };
  };
  const session = async (run: object, set: object = {}) => {
    const phase = (run as { phase?: string }).phase || "preparing";
    return String((await AutoApplySessionModel.create({ userId: ann.id, status: phase, prompt: "engineer", filters: {}, run: { id: "first", phase, startedAt: ago(20 * minutes), updatedAt: ago(10 * minutes), ...run }, ...set }))._id);
  };
  const jobIn = async (sessionId: string, key: string, set: object = {}) => String((await AutoApplyJobCandidateModel.create({ sessionId, userId: ann.id, title: key, company: "Acme", dedupeKey: key, url: `https://x.example/${key}`, status: "selected", ...set }))._id);

  await runSuite("cron", [
    ["refuses with no secret, a wrong secret, and any secret when none is set", async () => {
      process.env.CRON_SECRET = SECRET;
      for (const authorization of ["", "Bearer ", "Bearer wrong", SECRET, `bearer ${SECRET}`, `Bearer ${SECRET}x`]) assert.equal((await call(GET as never, null, { headers: { authorization } })).status, 401, authorization);
      assert.equal((await call(GET as never, null)).status, 401);
      assert.equal((await call(GET as never, ann)).status, 401, "a signed-in person is not the scheduler");
      for (const unset of [undefined, "", "  "]) {
        if (unset === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = unset;
        for (const authorization of ["", "Bearer", "Bearer ", "Bearer undefined", `Bearer ${SECRET}`]) assert.equal((await call(GET as never, null, { headers: { authorization } })).status, 401, `unset: ${authorization}`);
      }
      assert.equal(isCronRequest({ get: () => "Bearer " } as unknown as Headers), false, "an empty secret never matches, however the header arrives");
      assert.equal(later.length, 0, "a refused call starts nothing");
      process.env.CRON_SECRET = SECRET;
      assert.equal((await call(GET as never, null, { headers: { authorization: `Bearer ${SECRET}` } })).status, 202);
      assert.equal(later.length, 1);
      await reset();
    }],
    ["finishes a document whose tab was closed", async () => {
      await reset();
      const { runId, id } = await documentRun({ owner: "dead", leaseUntil: ago(minutes), claims: 1 });
      const offline = fakeDeps({ brief: new Error("offline"), content: new Error("offline"), design: new Error("offline"), review: new Error("offline") }, { render: async () => { throw new ChromiumUnavailable("no browser in this test"); } });
      const summary = await sweep({ ...idle, advance: (run) => advanceRun(run, offline.deps) });
      assert.equal(summary.documents, 1);
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(run!.status, "done", run!.reply || "");
      assert.ok((await service.getDocument(ann.id, id)).document.turns.length);
    }],
    ["two sweeps at once do the work once", async () => {
      await reset();
      const { runId } = await documentRun({ leaseUntil: ago(minutes) });
      let steps = 0;
      const offline = fakeDeps({ brief: async () => { steps += 1; await new Promise((done) => setTimeout(done, 200)); throw new Error("offline"); } }, { render: async () => { throw new ChromiumUnavailable("no browser in this test"); } });
      const deps = { ...idle, advance: (run: string) => advanceRun(run, offline.deps) };
      await Promise.all([sweep(deps), sweep(deps), sweep(deps)]);
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(run!.claims, 1, "one sweep got it");
      assert.ok(steps <= 1);
      assert.equal(await DocumentVersionModel.countDocuments({ documentId: run!.documentId, status: "published" }), 1);
    }],
    ["leaves cancelled, finished and held document runs alone, and ends one a day old", async () => {
      await reset();
      await documentRun({ status: "cancelled", leaseUntil: null });
      await documentRun({ status: "done", leaseUntil: null });
      await documentRun({ leaseUntil: new Date(Date.now() + minutes) });
      const old = await DocumentRunModel.findById((await documentRun()).runId).lean();
      await DocumentRunModel.collection.deleteOne({ _id: old!._id });
      await DocumentRunModel.collection.insertOne({ ...old, _id: Types.ObjectId.createFromTime(Date.now() / 1000 - 25 * 3600), leaseUntil: null } as never);
      const summary = await sweep(idle);
      assert.deepEqual(advanced, []);
      assert.equal(summary.ended, 1);
      assert.equal(await DocumentRunModel.countDocuments({ _id: { $lt: Types.ObjectId.createFromTime(Date.now() / 1000 - 24 * 3600) }, status: "running" }), 0);
    }],
    ["gives one account one place in a sweep, and never takes up a run past its limit", async () => {
      await reset();
      for (let i = 0; i < 3; i += 1) await documentRun({ leaseUntil: null });
      assert.equal((await documents.stalledRuns(9)).length, 1);
      const worn = await documentRun({ leaseUntil: null, claims: documents.MAX_CLAIMS });
      await advanceRun(worn.runId, fakeDeps({ brief: new Error("must not be asked") }).deps);
      assert.equal((await DocumentRunModel.findById(worn.runId).lean())!.claims, documents.MAX_CLAIMS);
      assert.ok(!(await service.stoppedRuns(ann.id)).includes(worn.runId));
    }],
    ["ends a document run that keeps dying, frees the document, and takes at most two at a time", async () => {
      await reset();
      const { runId, id } = await documentRun({ leaseUntil: ago(minutes), claims: documents.MAX_CLAIMS });
      const live = await documentRun({ leaseUntil: new Date(Date.now() + minutes), claims: documents.MAX_CLAIMS });
      for (let i = 0; i < 3; i += 1) await documentRun({ leaseUntil: null });
      assert.ok(!(await documents.stalledRuns(9)).includes(runId));
      const [first, second] = await Promise.all([sweep(idle), sweep(idle)]);
      assert.equal(first.ended + second.ended, 1);
      assert.ok(first.documents <= 2 && !advanced.includes(runId));
      const run = await DocumentRunModel.findById(runId).lean();
      assert.equal(run!.status, "failed");
      assert.match(run!.reply!, /send your request again/);
      assert.equal((await CareerDocumentModel.findById(id).lean())!.activeRunId, null);
      assert.equal((await DocumentRunModel.findById(live.runId).lean())!.status, "running", "a worker still has this one");
      assert.equal(pokes, 2, "unfinished runs are passed on");
    }],
    ["a document call that runs out of time passes the run on, and a finished or hopeless one does not", async () => {
      await reset();
      const { runId } = await documentRun({ leaseUntil: null });
      const poke = async () => { pokes += 1; };
      await documents.advanceAndPassOn(runId, async () => undefined, poke);
      assert.equal(pokes, 1);
      await DocumentRunModel.updateOne({ _id: runId }, { $set: { claims: documents.MAX_CLAIMS } });
      await documents.advanceAndPassOn(runId, async () => undefined, poke);
      await DocumentRunModel.updateOne({ _id: runId }, { $set: { claims: 1, status: "done" } });
      await documents.advanceAndPassOn(runId, async () => undefined, poke);
      assert.equal(pokes, 1);
    }],
    ["the secret is only ever sent to this project's own production address", async () => {
      const real = globalThis.fetch;
      const sent: Array<{ url: string; redirect?: string; auth: string }> = [];
      globalThis.fetch = (async (url: string, init: RequestInit) => { sent.push({ url, redirect: init.redirect, auth: (init.headers as Record<string, string>).authorization }); return new Response("{}", { status: 202 }); }) as typeof fetch;
      try {
        process.env.CRON_SECRET = SECRET;
        assert.equal(await pokeSweep(), false, "not on Vercel");
        process.env.VERCEL_PROJECT_PRODUCTION_URL = "cva.example";
        process.env.VERCEL_ENV = "preview";
        assert.equal(await pokeSweep(), false, "a preview must not drive production");
        process.env.VERCEL_ENV = "production";
        assert.equal(await pokeSweep(), true);
        delete process.env.CRON_SECRET;
        assert.equal(await pokeSweep(), false);
        assert.deepEqual(sent, [{ url: "https://cva.example/api/cron/sweep", redirect: "error", auth: `Bearer ${SECRET}` }]);
      } finally { globalThis.fetch = real; delete process.env.VERCEL_ENV; delete process.env.VERCEL_PROJECT_PRODUCTION_URL; process.env.CRON_SECRET = SECRET; }
    }],
    ["finishes preparing applications without approving any, even with the auto-approve rule on", async () => {
      await reset();
      const id = await session({}, { filters: { autoApproveMinFit: 50 } });
      const [stuck, waiting, done] = [await jobIn(id, "stuck", { status: "preparing", preparingStartedAt: ago(10 * minutes) }), await jobIn(id, "waiting", { fitScore: 90 }), await jobIn(id, "done", { status: "prepared", fitScore: 95 })];
      const prepared: string[] = [];
      const prepare = async ({ jobId }: { jobId: string }) => { prepared.push(jobId); await AutoApplyJobCandidateModel.updateOne({ _id: jobId }, { $set: { status: "prepared" } }); return { status: "prepared" } as never; };
      await sweep({ ...idle, carryOn: (rescue) => auto.continueStalledRun(rescue, { prepare, pipeline: async () => assert.fail("not a search") }) });
      assert.deepEqual(prepared.sort(), [stuck, waiting].sort());
      assert.deepEqual((await AutoApplyJobCandidateModel.find({ _id: { $in: [stuck, waiting, done] } }).lean()).map((job) => job.status), ["prepared", "prepared", "prepared"], "nothing is approved");
      const after = await AutoApplySessionModel.findById(id).lean();
      assert.deepEqual([after!.status, after!.run!.phase, after!.run!.message], ["review", "idle", "Applications ready to review"]);
    }],
    ["two sweeps take over an Auto Apply run once; cancelled, live and old ones are left alone", async () => {
      await reset();
      const id = await session({ phase: "scoring" });
      const cancelled = await session({ phase: "cancelled" }, { status: "searching" });
      const alive = await session({ updatedAt: ago(minutes) });
      const old = await session({ startedAt: ago(25 * 60 * minutes) });
      const taken: string[] = [];
      const deps = { ...idle, carryOn: async ({ sessionId }: { sessionId: string }) => { taken.push(sessionId); } };
      await Promise.all([sweep(deps), sweep(deps), sweep(deps)]);
      assert.deepEqual(taken, [id]);
      for (const [other, phase] of [[cancelled, "cancelled"], [alive, "preparing"], [old, "preparing"]] as const) { const run = (await AutoApplySessionModel.findById(other).lean())!.run!; assert.deepEqual([run.id, run.phase], ["first", phase]); }
      assert.match((await AutoApplySessionModel.findById(id).lean())!.run!.id!, /^rescue1:/);
    }],
    ["a Stop pressed while it prepares ends the run and starts no more applications", async () => {
      await reset();
      const id = await session({});
      for (let i = 0; i < 8; i += 1) await jobIn(id, `job${i}`);
      let prepared = 0;
      const prepare = async ({ jobId }: { jobId: string }) => { prepared += 1; await AutoApplyJobCandidateModel.updateOne({ _id: jobId }, { $set: { status: "prepared" } }); await AutoApplySessionModel.updateOne({ _id: id }, { $set: { "run.phase": "cancelled" } }); return {} as never; };
      await sweep({ ...idle, carryOn: (rescue) => auto.continueStalledRun(rescue, { prepare, pipeline: async () => undefined }) });
      assert.ok(prepared <= 3, `${prepared} were prepared`);
      assert.equal((await AutoApplySessionModel.findById(id).lean())!.status, "stopped");
    }],
    ["an Auto Apply run that keeps dying is ended with a message", async () => {
      await reset();
      const id = await session({});
      const stuck = await jobIn(id, "stuck", { status: "preparing", preparingStartedAt: ago(10 * minutes) });
      let taken = 0;
      for (let i = 0; i < 6; i += 1) { await sweep({ ...idle, carryOn: async () => { taken += 1; } }); await AutoApplySessionModel.collection.updateOne({ _id: new Types.ObjectId(id) }, { $set: { "run.updatedAt": ago(10 * minutes) } }); }
      assert.equal(taken, auto.MAX_RESCUES);
      const after = await AutoApplySessionModel.findById(id).lean();
      assert.deepEqual([after!.status, after!.run!.phase], ["failed", "failed"]);
      assert.match(after!.lastError!, /press Prepare/);
      assert.equal((await AutoApplyJobCandidateModel.findById(stuck).lean())!.status, "selected");
    }],
    ["a search that would end by approving waits for the person instead", async () => {
      await reset();
      const id = await session({ phase: "searching" }, { filters: { autoApproveMinFit: 80 } });
      await sweep({ ...idle, carryOn: async () => assert.fail("must not run") });
      const after = await AutoApplySessionModel.findById(id).lean();
      assert.deepEqual([after!.status, after!.run!.phase], ["review", "idle"]);
      assert.ok(after!.run!.message);
    }],
    ["opening a silent Auto Apply run carries it on instead of ending it", async () => {
      await reset();
      const { GET } = await import("../../src/app/api/auto-apply/session/[id]/route");
      const recent = await session({ updatedAt: ago(3 * minutes) });
      const silent = await session({ updatedAt: ago(10 * minutes) });
      const openedRecent = await call(GET as never, ann, { id: recent });
      assert.equal(openedRecent.status, 200);
      assert.equal(openedRecent.json.session.run.phase, "preparing", "a run that is only a few minutes silent is left alone");
      const openedSilent = await call(GET as never, ann, { id: silent });
      assert.equal(openedSilent.status, 200);
      assert.match(openedSilent.json.session.run.id, /^rescue1:/);
      assert.equal(openedSilent.json.session.run.phase, "preparing");
      assert.equal(openedSilent.json.session.run.message, "Carrying on where it stopped");
      assert.equal(later.length, 1, "the rescue continues after the response");
    }],
    ["one part failing does not stop the others", async () => {
      await reset();
      const { runId } = await documentRun({ leaseUntil: null });
      await sweep({ ...idle, alerts: async () => { throw new Error("boards down"); } });
      assert.deepEqual(advanced, [runId]);
    }],
  ]);
}
main().catch((error) => { console.error(error); process.exit(1); });
