/**
 * "Answer once, apply to all" against a real MongoDB: questions the agent only met on the employer's form join the list, one answer is remembered
 * and lets those applications run again, and nothing approved is changed. Needs TEST_MONGO_URI pointing at a disposable database on this
 * machine. Runs as part of `npm run test:ledger`.
 */
import assert from "node:assert/strict";
import mongoose from "mongoose";

const uri = process.env.TEST_MONGO_URI || "";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) { console.error("Set TEST_MONGO_URI to a disposable MongoDB on this machine."); process.exit(1); }
process.env.MONGO_URI = uri;

async function main() {
  const { loadOpenQuestions, answerOpenQuestion } = await import("../../src/lib/auto-apply/inbox");
  const { connectToDatabase } = await import("../../src/lib/db");
  const { AutoApplyJobCandidateModel: Jobs } = await import("../../src/lib/models/AutoApplyJobCandidate");
  const { AutoApplyApplicationDraftModel: Drafts } = await import("../../src/lib/models/AutoApplyApplicationDraft");
  const { AutoApplyMemoryModel: Memory } = await import("../../src/lib/models/AutoApplyMemory");
  await connectToDatabase();

  const id = () => new mongoose.Types.ObjectId();
  const userId = id();
  const sessionId = id();
  const kafka = "Have you used Apache Kafka in production?";
  const clearance = "Do you hold a current security clearance?";
  const approvedAt = new Date("2026-12-01T00:00:00Z");
  const make = async (name: string, missing: string[], stop = "gap") => {
    const jobId = id();
    await Jobs.collection.insertOne({ _id: jobId, userId, sessionId, dedupeKey: String(jobId), title: name, company: `${name} Co`, status: "approved", agent: { status: "blocked", stop, running: false, missing, reason: "Required field not covered" }, lastError: "Required field not covered", stageHistory: [], createdAt: new Date() });
    await Drafts.collection.insertOne({ _id: id(), userId, sessionId, jobCandidateId: jobId, answers: [], payloadHash: "approved-hash", approvedAt, createdAt: new Date() });
    return jobId;
  };
  const onlyKafka = await make("Alpha", [kafka]);
  // One-off wording is answered on the form: kept here, it could only be carried by a memory another employer's form would reuse.
  const both = await make("Beta", [kafka, clearance, "Resume", "Have you applied to us before?", "Why do you want to work here?"]);
  // The page refused automation. Answering a question must not send the agent back to it.
  const refused = await make("Gamma", [kafka], "refused");
  const args = { userId: String(userId), sessionId: String(sessionId) };

  const groups = await loadOpenQuestions(args);
  assert.deepEqual(groups.map((group) => group.label), [kafka], "a declaration and a file field are answered on the form, not here");
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[0].mustRemember, true, "an answer that only the memory can carry is always remembered");
  console.log("PASS a question met on the employer's form is listed once for every application that asks it");

  const result = await answerOpenQuestion({ ...args, key: groups[0].key, value: "No", remember: false });
  assert.deepEqual(result, { filled: 2, stillOpen: 0 });
  assert.equal((await Memory.findOne({ userId, questionPattern: kafka }).lean())?.answer, "No");
  assert.deepEqual(await loadOpenQuestions(args), [], "an answered question is not asked again");
  console.log("PASS one answer is remembered and the question leaves the list");

  const free = await Jobs.findById(onlyKafka).lean();
  assert.equal(free?.agent?.status || "", "", "everything it was missing is answered, so the next start runs it");
  assert.equal(free?.lastError, "");
  assert.equal((await Jobs.findById(both).lean())?.agent?.status, "blocked", "it still needs the clearance answer");
  assert.equal((await Jobs.findById(refused).lean())?.agent?.status, "blocked", "a refused page stays stopped");
  const draft = await Drafts.findOne({ jobCandidateId: onlyKafka }).lean();
  assert.equal(draft?.payloadHash, "approved-hash");
  assert.deepEqual(draft?.approvedAt, approvedAt, "the approval is left as it was");
  console.log("PASS a fully answered application can run again, and no approval is changed");

  await Promise.all([Jobs.deleteMany({ userId }), Drafts.deleteMany({ userId }), Memory.deleteMany({ userId })]);
  await mongoose.disconnect();
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
