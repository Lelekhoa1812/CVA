import assert from "node:assert/strict";
import mongoose from "mongoose";
import { setup } from "./harness";

async function main() {
  const { person, call, finish } = await setup("cva_job_history_test");
  try {
    const { JobLeadModel } = await import("../../src/lib/models/JobLead");
    const { GET } = await import("../../src/app/api/jobs/route");
    const owner = await person("history-owner");
    const other = await person("history-other");
    const date = new Date("2024-01-01T00:00:00Z");
    await JobLeadModel.collection.insertMany([
      ...Array.from({ length: 1051 }, (_, index) => ({
        userId: new mongoose.Types.ObjectId(owner.id), dedupeKey: `tracked-${index}`, title: `Job ${index}`,
        track: { stage: index < 105 ? "offer" : "saved", ...(index < 30 ? {} : { updatedAt: date }) },
      })),
      { userId: new mongoose.Types.ObjectId(other.id), dedupeKey: "other", title: "Other", track: { stage: "offer", updatedAt: date } },
    ]);
    const target = await JobLeadModel.findOne({ userId: owner.id, title: "Job 0" }).lean();
    assert.ok(target);
    const seen = new Set<string>();
    let cursor = "";
    do {
      const query = `?history=1${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const result = await call(GET, owner, { query });
      assert.equal(result.status, 200);
      for (const job of result.json.jobs) {
        assert.ok(!seen.has(job._id));
        seen.add(job._id);
      }
      cursor = result.json.nextCursor || "";
      if (seen.size === 50) {
        assert.ok(!seen.has(String(target._id)), "the updated job must be on a later page");
        await JobLeadModel.updateOne({ _id: target._id }, { $set: { "track.updatedAt": new Date("2026-01-01T00:00:00Z"), "track.stage": "offer" } });
      }
    } while (cursor);
    assert.equal(seen.size, 1051);
    assert.ok(seen.has(String(target._id)), "an update while paging must not hide a tracked job");
    const offers = new Set<string>();
    cursor = "";
    do {
      const query = `?history=1&scope=offers${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const result = await call(GET, owner, { query });
      assert.equal(result.status, 200);
      for (const job of result.json.jobs) {
        assert.notEqual(job.title, "Other");
        assert.ok(!offers.has(job._id));
        offers.add(job._id);
      }
      cursor = result.json.nextCursor || "";
    } while (cursor);
    assert.equal(offers.size, 105);
    assert.equal((await call(GET, owner, { query: "?history=1&cursor=bad" })).status, 400);
    for (const value of [{ id: "bad", updatedAt: null }, { id: "000000000000000000000000", updatedAt: "bad" }, { id: "000000000000000000000000" }]) {
      const bad = Buffer.from(JSON.stringify(value)).toString("base64url");
      assert.equal((await call(GET, owner, { query: `?history=1&cursor=${bad}` })).status, 400);
    }
    assert.equal((await call(GET, owner)).json.jobs.length, 1000);
    console.log("PASS owner-scoped history reaches 1051 jobs including missing dates and the older offer; cursor validation and legacy limit remain intact");

    // Notes and stage history are shown on the job page only, so the lists leave them out.
    const first = (await call(GET, owner)).json.jobs[0] as { _id: string; track: { stage: string } };
    await JobLeadModel.collection.updateOne({ _id: new mongoose.Types.ObjectId(first._id) }, { $set: { "track.notes": "A private note", "track.history": [{ stage: "saved", at: new Date() }] } });
    const listed = (await call(GET, owner)).json.jobs.find((job: { _id: string }) => job._id === first._id) as { track: Record<string, unknown> };
    assert.equal(listed.track.stage, first.track.stage, "the list still carries the stage");
    assert.ok(!("notes" in listed.track) && !("history" in listed.track), "the list sends no notes or stage history");
    const history = (await call(GET, owner, { query: "?history=1&scope=tracked" })).json.jobs as Array<{ track: Record<string, unknown> }>;
    assert.ok(history.length > 0 && history.every((job) => !("notes" in job.track) && !("history" in job.track)), "history pages send no notes or stage history");

    // Search results are found through the index that holds the stage, not by reading every tracked job.
    const { foundQuery } = await import("../../src/lib/jobs/tracker");
    await JobLeadModel.collection.insertMany(Array.from({ length: 5 }, (_, index) => ({ userId: new mongoose.Types.ObjectId(owner.id), dedupeKey: `found-${index}`, title: `Found ${index}`, updatedAt: new Date(Date.now() - index * 1000) })));
    await JobLeadModel.createIndexes();
    const plan = (await JobLeadModel.find(foundQuery(owner.id)).sort({ updatedAt: -1 }).limit(200).explain("executionStats")) as unknown;
    const info = (Array.isArray(plan) ? plan[0] : plan) as { queryPlanner: { winningPlan: unknown }; executionStats: { totalDocsExamined: number } };
    const stageNames = (node: unknown): string[] => { const stage = node as { stage?: string; inputStage?: unknown } | null; return stage ? [stage.stage ?? "", ...stageNames(stage.inputStage)] : []; };
    const stages = stageNames(info.queryPlanner.winningPlan);
    assert.ok(!stages.includes("COLLSCAN") && stages.includes("IXSCAN"), `search results are not read through an index: ${stages.join(" > ")}`);
    assert.ok(info.executionStats.totalDocsExamined <= 5, `read ${info.executionStats.totalDocsExamined} jobs to find 5 search results`);
    const found = (await call(GET, owner, { query: "?scope=found" })).json.jobs as Array<{ title: string }>;
    assert.deepEqual(found.map((job) => job.title).sort(), ["Found 0", "Found 1", "Found 2", "Found 3", "Found 4"]);
    console.log("PASS job lists leave out notes and stage history, and search results are found through their index");
  } finally {
    await finish();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
