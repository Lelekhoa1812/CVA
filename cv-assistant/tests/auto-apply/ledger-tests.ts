/**
 * Submission ledger against a real MongoDB and a form served from this machine: one posting is sent at most once, even when several runs race,
 * when the process is killed straight after Submit, and when the same posting turns up in a later session.
 * Needs TEST_MONGO_URI pointing at a disposable database on this machine. Run with `npm run test:ledger`.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import mongoose from "mongoose";

const uri = process.env.TEST_MONGO_URI || "";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) { console.error("Set TEST_MONGO_URI to a disposable MongoDB on this machine."); process.exit(1); }
process.env.MONGO_URI = uri;

async function main() {
  const agentRun = await import("../../src/lib/auto-apply/agent-run");
  const agentApplyJob = (args: { jobId: string; userId: string; mode: "submit"; force?: boolean }) => agentRun.agentApplyJob({ ...args, allowLocalUrls: true, confirmTimeoutMs: 8_000 });
  if (process.argv[2] === "child") { await agentApplyJob({ jobId: process.argv[3], userId: process.argv[4], mode: "submit" }); return; }
  const { connectToDatabase } = await import("../../src/lib/db");
  const { claimSubmission, postingKey, priorSubmission, recordUserSubmission, releaseSubmission, settleSubmission } = await import("../../src/lib/auto-apply/submission-ledger");
  const { hashApplicationPayload } = await import("../../src/lib/auto-apply/prepare");
  const { AutoApplyJobCandidateModel: Jobs } = await import("../../src/lib/models/AutoApplyJobCandidate");
  const { AutoApplyApplicationDraftModel: Drafts } = await import("../../src/lib/models/AutoApplyApplicationDraft");
  const { AutoApplySessionModel: Sessions } = await import("../../src/lib/models/AutoApplySession");
  const { UserModel } = await import("../../src/lib/models/User");
  await connectToDatabase();
  const id = () => new mongoose.Types.ObjectId();
  const userId = id();
  const u = userId.toString();

  // Identity
  const gh = { applyUrl: "https://boards.greenhouse.io/acme/jobs/4001?gh_src=abc", title: "Engineer", company: "Acme" };
  assert.equal(postingKey(gh), postingKey({ applyUrl: "https://job-boards.greenhouse.io/acme/jobs/4001" }));
  assert.equal(postingKey({ applyUrl: "https://x.example/jobs/9/?utm_source=a" }), postingKey({ applyUrl: "https://www.x.example/jobs/9" }));
  assert.notEqual(postingKey({ applyUrl: "https://x.example/apply?id=1" }), postingKey({ applyUrl: "https://x.example/apply?id=2" }));
  console.log("PASS the same posting has one key across links, and different postings do not share one");

  // Ten runs race for one posting.
  const race = { _id: id(), ...gh };
  const claims = await Promise.all(Array.from({ length: 10 }, () => claimSubmission({ userId: u, job: race, payloadHash: "h" })));
  const won = claims.filter((claim) => claim.ok);
  assert.equal(won.length, 1);
  console.log("PASS ten simultaneous claims give one winner");
  assert.equal((await claimSubmission({ userId: id().toString(), job: race, payloadHash: "h" })).ok, true, "another person may apply for the same job");
  const attempt = won[0].ok ? won[0].attemptId : "";
  await settleSubmission(u, attempt, { state: "submitted", confirmation: "Thank you for applying" });
  assert.equal(await releaseSubmission(u, race), false, "a confirmed application is never released");
  assert.match((await priorSubmission(u, { _id: id(), title: "Engineer", company: "ACME", applyUrl: "https://seek.example/77" }))?.reason || "", /another link/);
  console.log("PASS a confirmed application stays claimed, and the same role through another link is flagged");
  const mine = { _id: id(), title: "Analyst", company: "Beta", applyUrl: "https://beta.example/1" };
  await recordUserSubmission(u, mine);
  assert.equal((await claimSubmission({ userId: u, job: mine, payloadHash: "h" })).ok, false);
  assert.equal(await releaseSubmission(u, mine), true);
  console.log("PASS an application the person sent blocks the agent until they undo it");

  // A real run, killed as soon as the employer's server has the form.
  let received = 0;
  let onReceived = () => undefined as void;
  let reply: "hang" | "reject" | "drop" | "thanks" = "hang";
  const form = (note = "") => `<!doctype html><h1>Tester</h1>${note}<form method="post" action="/apply"><label for="n">Full name *</label><input id="n" name="name" required><label for="e">Email *</label><input id="e" name="email" type="email" required><label for="p">Phone</label><input id="p" name="phone"><button type="submit">Submit application</button></form>`;
  const server = http.createServer((req, res) => {
    if (req.method !== "POST") return void res.setHeader("content-type", "text/html").end(form());
    received += 1;
    req.resume().on("end", () => {
      onReceived();
      if (reply === "thanks") res.setHeader("content-type", "text/html").end("<p>Thank you for applying.</p>");
      if (reply === "reject") res.setHeader("content-type", "text/html").end(form('<p role="alert">This field is required</p>'));
      if (reply === "drop") res.destroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  await UserModel.collection.insertOne({ _id: userId, username: u, email: `${u}@example.test`, password: "x", profile: { name: "Test Person", email: "test@example.test", phone: "0400000000" } });
  const answers = [["name", "Full name", "Test Person", "text"], ["email", "Email", "test@example.test", "email"], ["phone", "Phone", "0400000000", "text"]].map(([fieldName, label, value, type]) => ({ questionId: fieldName, fieldName, label, value, type, category: "other", required: true, options: [], source: "user", confidence: 1, needsInput: false, sensitive: false }));
  const make = async (path: string, title: string) => {
    const session = await Sessions.create({ userId, filters: { applyMode: "agent_submit" } } as never) as unknown as { _id: mongoose.Types.ObjectId };
    const applyUrl = `http://127.0.0.1:${port}${path}`;
    const job = await Jobs.create({ userId, sessionId: session._id, dedupeKey: id().toString(), title, company: "Local", applyUrl, status: "approved" });
    await Drafts.create({ userId, sessionId: session._id, jobCandidateId: job._id, answers, applyUrl, coverLetterText: "", payloadHash: hashApplicationPayload({ answers: answers as never, coverLetter: "", applyUrl }), approvedAt: new Date() });
    return job._id.toString();
  };
  const crashed = await make("/jobs/1", "Tester one");
  const child = spawn(process.execPath, ["-r", "tsconfig-paths/register", "-r", "sucrase/register/ts", __filename, "child", crashed, u], { env: process.env, stdio: ["ignore", "ignore", "inherit"] });
  await new Promise<void>((resolve, reject) => { onReceived = resolve; setTimeout(() => reject(new Error("the form never arrived")), 45_000).unref(); });
  const browsers = spawnSync("pgrep", ["-P", String(child.pid)], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).map(Number);
  child.kill("SIGKILL");
  for (const pid of browsers) try { process.kill(pid); } catch { /* already gone */ }
  await Jobs.updateOne({ _id: crashed }, { $set: { "agent.at": new Date(Date.now() - 3_600_000) } });
  const again = await agentApplyJob({ jobId: crashed, userId: u, mode: "submit", force: true });
  assert.equal(again.status, "skipped");
  const later = await agentApplyJob({ jobId: await make("/jobs/1?utm_source=x", "Tester one"), userId: u, mode: "submit", force: true });
  assert.equal(later.status, "skipped");
  assert.equal(received, 1);
  console.log("PASS a run killed after Submit is never sent again, by force or from a later session");

  onReceived = () => undefined;
  reply = "drop";
  const lost = await make("/jobs/2", "Tester two");
  assert.equal((await agentApplyJob({ jobId: lost, userId: u, mode: "submit" })).status, "uncertain");
  // Chrome itself resends a POST once when the server drops a preconnected socket, as it would for a person. What matters is that we add nothing.
  const afterDrop = received;
  assert.equal((await agentApplyJob({ jobId: lost, userId: u, mode: "submit", force: true })).status, "skipped");
  assert.equal(received, afterDrop);
  console.log("PASS a connection lost after Submit is uncertain, not failed, and force does not resend it");

  reply = "reject";
  const refused = await make("/jobs/3", "Tester three");
  assert.equal((await agentApplyJob({ jobId: refused, userId: u, mode: "submit" })).status, "failed");
  reply = "thanks";
  assert.equal((await agentApplyJob({ jobId: refused, userId: u, mode: "submit", force: true })).status, "submitted");
  console.log("PASS answers the form refused can be corrected and sent once");
  server.close();
  server.closeAllConnections();
}

main().then(() => mongoose.disconnect()).then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
