/**
 * The daily cap of agent submissions against a real MongoDB: the day starts at midnight in Sydney (whatever the server's own clock says), and the
 * cap cannot be passed by one person's sessions that submit at the same time. Needs TEST_MONGO_URI pointing at a disposable database on this
 * machine. Runs as part of `npm run test:ledger`.
 */
import assert from "node:assert/strict";
import mongoose from "mongoose";

const uri = process.env.TEST_MONGO_URI || "";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) { console.error("Set TEST_MONGO_URI to a disposable MongoDB on this machine."); process.exit(1); }
process.env.MONGO_URI = uri;
// Read when the module loads, so it is set before the import below.
process.env.AUTO_APPLY_AGENT_DAILY_CAP = "3";

async function main() {
  const quota = await import("../../src/lib/auto-apply/daily-quota");
  const agentRun = await import("../../src/lib/auto-apply/agent-run");
  const { connectToDatabase } = await import("../../src/lib/db");
  const { ApplicationSubmissionModel } = await import("../../src/lib/models/ApplicationSubmission");
  const { AutoApplyDailyQuotaModel } = await import("../../src/lib/models/AutoApplyDailyQuota");
  await connectToDatabase();
  assert.equal(agentRun.AGENT_DAILY_CAP, 3);

  // The day starts at Sydney midnight, not at the server's midnight.
  assert.equal(quota.sydneyDayStart(new Date("2026-12-30T14:30:00Z")).toISOString(), "2026-12-30T13:00:00.000Z", "01:30 in Sydney on 31 December starts at 13:00 UTC on 30 December");
  assert.equal(quota.sydneyDayStart(new Date("2026-12-30T12:30:00Z")).toISOString(), "2026-12-29T13:00:00.000Z", "23:30 in Sydney on 30 December is still that day");
  assert.equal(quota.sydneyDayStart(new Date("2026-07-01T15:00:00Z")).toISOString(), "2026-07-01T14:00:00.000Z", "Sydney in winter is ten hours ahead of UTC");
  console.log("PASS the agent's day starts at midnight in Sydney, whatever the server's time zone is");

  const id = () => new mongoose.Types.ObjectId();
  const jobFor = (n: number) => ({ _id: id(), title: `Role ${n}`, company: `Cap Co ${n}`, applyUrl: `https://cap.example/jobs/${n}-${Date.now()}` });

  // Eight submissions from one person, started at the same moment (as several sessions would), with a cap of three.
  const person = id();
  const burst = await Promise.all(Array.from({ length: 8 }, (_, n) => agentRun.reserveAgentSubmission({ userId: String(person), job: jobFor(n), payloadHash: "h" })));
  const admitted = burst.filter((claim) => claim.ok);
  assert.equal(admitted.length, 3, "concurrent sessions of one person send no more than the daily cap");
  assert.equal(await ApplicationSubmissionModel.countDocuments({ userId: person, by: "agent" }), 3);
  assert.equal((await agentRun.reserveAgentSubmission({ userId: String(person), job: jobFor(99), payloadHash: "h" })).ok, false, "the next one is refused");
  console.log("PASS eight simultaneous submissions from one person send exactly the daily cap");

  // An application that was not sent gives its place back, so the next one can use it.
  const first = admitted[0];
  if (!first.ok) throw new Error("expected an admitted claim");
  await agentRun.releaseAgentSubmission({ userId: String(person), attemptId: first.attemptId, day: first.day });
  assert.equal((await agentRun.reserveAgentSubmission({ userId: String(person), job: jobFor(100), payloadHash: "h" })).ok, true, "a place freed by an application that was not sent can be used");
  console.log("PASS an application that was not sent gives its place back");

  // Yesterday's submissions, in Sydney, do not use today's cap.
  const yesterday = id();
  const earlier = new Date(quota.sydneyDayStart().getTime() - 60 * 60_000);
  await ApplicationSubmissionModel.collection.insertMany([1, 2, 3].map((n) => ({ userId: yesterday, postingKey: `url:yesterday.example/${n}`, similarKey: "", state: "submitted", by: "agent", attemptId: `old-${n}`, payloadHash: "h", title: "Old", company: "Old Co", url: "", confirmation: "", jobCandidateId: id(), createdAt: earlier, updatedAt: earlier })));
  assert.equal((await agentRun.reserveAgentSubmission({ userId: String(yesterday), job: jobFor(200), payloadHash: "h" })).ok, true, "a submission from before the Sydney midnight does not count today");
  assert.equal(await AutoApplyDailyQuotaModel.countDocuments({ userId: yesterday }), 1);
  console.log("PASS submissions from before Sydney midnight do not count toward today");

  await Promise.all([ApplicationSubmissionModel.deleteMany({ userId: { $in: [person, yesterday] } }), AutoApplyDailyQuotaModel.deleteMany({ userId: { $in: [person, yesterday] } })]);
  await mongoose.disconnect();
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
