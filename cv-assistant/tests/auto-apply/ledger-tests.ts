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
process.env.AUTO_APPLY_QUIET_MS = "1500";

async function main() {
  const agentRun = await import("../../src/lib/auto-apply/agent-run");
  const agentApplyJob = (args: { jobId: string; userId: string; mode: "submit"; force?: boolean }) => agentRun.agentApplyJob({ ...args, allowLocalUrls: true, confirmTimeoutMs: 8_000 });
  if (process.argv[2] === "child") { await agentApplyJob({ jobId: process.argv[3], userId: process.argv[4], mode: "submit" }); return; }
  const { connectToDatabase } = await import("../../src/lib/db");
  const { claimSubmission, postingKey, priorSubmission, recordUserSubmission, releaseSubmission, settleSubmission } = await import("../../src/lib/auto-apply/submission-ledger");
  const { hashApplicationPayload, sha256 } = await import("../../src/lib/auto-apply/prepare");
  const lockedResume = "<!doctype html><html><body><h1>Test Person</h1><p>Locked resume</p></body></html>";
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

  // The person approves while their standing answers are being applied.
  {
  const { refreshStandingAnswers } = await import("../../src/lib/auto-apply/engine");
  await UserModel.create({ _id: userId, username: `ledger${Date.now() % 1e8}`, passwordHash: "x", profile: { name: "Casey Tester", email: "casey@example.com" } });
  const session = await Sessions.create({ userId, mode: "ai_coaching" });
  const waiting = await Jobs.create({ userId, sessionId: session._id, dedupeKey: "refresh", title: "Tester", company: "Acme", applyUrl: "https://acme.example/r", status: "needs_input" });
  const open = { questionId: "email", value: "", needsInput: true };
  const draft = await Drafts.create({ userId, sessionId: session._id, jobCandidateId: waiting._id, applyUrl: "https://acme.example/r", employerQuestions: [{ id: "email", fieldName: "email", label: "Email", type: "email", required: true, options: [], category: "email" }], answers: [open], payloadHash: "seen" });
  const updateOne = Drafts.updateOne.bind(Drafts);
  const approvedAt = new Date();
  (Drafts as unknown as { updateOne: unknown }).updateOne = async (...args: Parameters<typeof updateOne>) => {
    await updateOne({ _id: draft._id }, { $set: { approvedAt, finalReviewStatus: "approved" } });
    return updateOne(...args);
  };
  assert.equal(await refreshStandingAnswers({ sessionId: String(session._id), userId: u }), 0);
  (Drafts as unknown as { updateOne: unknown }).updateOne = updateOne;
  assert.equal((await Drafts.findById(draft._id))?.payloadHash, "seen", "what was approved is not changed afterwards");
  await updateOne({ _id: draft._id }, { $set: { approvedAt: null } });
  assert.equal(await refreshStandingAnswers({ sessionId: String(session._id), userId: u }), 1, "an unapproved draft is still filled in");
  await Promise.all([Drafts.deleteMany({ sessionId: session._id }), Jobs.deleteMany({ sessionId: session._id }), Sessions.deleteOne({ _id: session._id }), UserModel.deleteOne({ _id: userId })]);
  console.log("PASS standing answers never change an application that was approved in the meantime");
  }

  // Deleting a search takes everything it held, and nothing of anyone else's.
  {
  const { deleteAutoApplySession } = await import("../../src/lib/auto-apply/delete-session");
  const make = async (owner: mongoose.Types.ObjectId, phase = "idle", job: Record<string, unknown> = {}) => {
    const session = await Sessions.create({ userId: owner, mode: "ai_coaching", run: { phase } });
    const role = await Jobs.create({ userId: owner, sessionId: session._id, dedupeKey: "d", title: "Tester", company: "Acme", applyUrl: "https://acme.example/d", status: "prepared", ...job });
    await Drafts.create({ userId: owner, sessionId: session._id, jobCandidateId: role._id, applyUrl: "https://acme.example/d" });
    return String(session._id);
  };
  const left = async (sessionId: string) => (await Sessions.countDocuments({ _id: sessionId })) + (await Jobs.countDocuments({ sessionId })) + (await Drafts.countDocuments({ sessionId }));
  const other = id();
  const [mine, theirs, busy, applying] = [await make(userId), await make(other), await make(userId, "searching"), await make(userId, "idle", { agent: { running: true } })];
  assert.equal(await deleteAutoApplySession(u, theirs), "missing");
  assert.equal(await left(theirs), 3, "another person's search is untouched");
  assert.equal(await deleteAutoApplySession(u, busy), "busy");
  assert.equal(await deleteAutoApplySession(u, applying), "busy", "never while an application is being sent");
  assert.equal(await deleteAutoApplySession(u, mine), "deleted");
  assert.equal(await left(mine), 0);
  for (const sessionId of [theirs, busy, applying]) await Promise.all([Drafts.deleteMany({ sessionId }), Jobs.deleteMany({ sessionId }), Sessions.deleteOne({ _id: sessionId })]);
  console.log("PASS deleting a search removes what it held, and is refused while it works or belongs to someone else");
  }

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
  let switchSession = null as mongoose.Types.ObjectId | null;
  let onReceived = () => undefined as void;
  let reply: "hang" | "reject" | "drop" | "thanks" = "hang";
  const form = (note = "") => `<!doctype html><h1>Tester</h1>${note}<form method="post" action="/apply"><label for="n">Full name *</label><input id="n" name="name" required><label for="e">Email *</label><input id="e" name="email" type="email" required><label for="p">Phone</label><input id="p" name="phone"><button type="submit">Submit application</button></form>`;
  const continueForm = `<!doctype html><h1>Tester</h1><form method="post" action="/jobs/gap-next"><label for="n">Full name *</label><input id="n" name="name" required><label for="e">Email *</label><input id="e" name="email" type="email" required><label for="p">Phone</label><input id="p" name="phone"><button>Continue</button></form>`;
  const server = http.createServer((req, res) => {
    if (req.method !== "POST") {
      res.setHeader("content-type", "text/html");
      // The applicant changes the session's apply mode while the agent is filling the form.
      if (req.url === "/jobs/switch" || req.url === "/jobs/switch-next") {
        void Sessions.updateOne({ _id: switchSession }, { $set: { "filters.applyMode": "manual" } }).then(() => res.end(req.url === "/jobs/switch" ? form() : continueForm));
        return;
      }
      if (req.url === "/jobs/gap") return void res.end(continueForm);
      if (req.url === "/jobs/gap-plain") return void res.end(continueForm.replace('action="/jobs/gap-next"', 'action="/jobs/gap-closed-next"'));
      if (req.url === "/jobs/gap-closed") return void res.end(continueForm.replace('action="/jobs/gap-next"', 'action="/jobs/gap-closed-next"'));
      if (req.url === "/jobs/wall") return void res.end(`<div id="w"><h1>Sign in to apply</h1><p>Log in to apply for this role.</p><button onclick="document.getElementById('w').remove();document.getElementById('f').hidden=false">Enter</button></div><div id="f" hidden>${form().replace("<!doctype html>", "")}</div>`);
      if (req.url === "/jobs/extra" || req.url === "/jobs/closed") return void res.end(form().replace("<button", '<label for="t">Favourite test tool *</label><input id="t" name="tool" required><label for="l">Do you hold a forklift licence? *</label><input id="l" name="licence" required><button'));
      return void res.end(form());
    }
    // Continue sends the details; the next page asks for something the approved answers do not cover.
    if (req.url === "/jobs/gap-next" || req.url === "/jobs/gap-closed-next") {
      received += 1;
      const question = req.url === "/jobs/gap-next" ? '<label for="y">Years of experience *</label><input id="y" name="years" required>' : '<label for="q">Notice period *</label><input id="q" name="notice" required>';
      return void req.resume().on("end", () => res.setHeader("content-type", "text/html").end(`<h1>Tester</h1><form method="post" action="/apply">${question}<button>Submit application</button></form>`));
    }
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
    // The approval records the account's session version, and the resume is locked when the application is prepared.
    const job = await Jobs.create({ userId, sessionId: session._id, dedupeKey: id().toString(), title, company: "Local", applyUrl, status: "approved", approvedUserVersion: 0 });
    await Drafts.create({ userId, sessionId: session._id, jobCandidateId: job._id, answers, applyUrl, coverLetterText: "", resumeHtml: lockedResume, resumeHash: sha256(lockedResume), payloadHash: hashApplicationPayload({ answers: answers as never, coverLetter: "", applyUrl, resumeHash: sha256(lockedResume) }), approvedAt: new Date() });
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

  // A sign-in stops the run; the tab waits, and the agent finishes in it once the applicant is through.
  const { chromium } = await import("playwright");
  const { heldPage } = await import("../../src/lib/auto-apply/held-tabs");
  const { AutoApplyMemoryModel: Memory } = await import("../../src/lib/models/AutoApplyMemory");
  const chrome = await chromium.launch({ headless: true, executablePath: process.env.AUTO_APPLY_BROWSER_PATH || undefined }).catch(() => chromium.launch({ headless: true, channel: "chrome" }));
  const browser = await chrome.newContext();
  const until = async (what: string, done: () => Promise<boolean>) => { for (const end = Date.now() + 30_000; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 300))) if (await done()) return; throw new Error(`Timed out: ${what}`); };
  const runHeld = (jobId: string) => agentRun.agentApplyJob({ jobId, userId: u, mode: "submit", allowLocalUrls: true, confirmTimeoutMs: 8_000, browser });
  const stage = async (jobId: string) => (await Jobs.findById(jobId).lean())!;

  await Promise.all([
    (async () => {
      const jobId = await make("/jobs/wall", "Tester wall");
      const stopped = await runHeld(jobId);
      assert.equal(stopped.status, "blocked");
      assert.equal((await stage(jobId)).agent?.waiting, true);
      await heldPage(jobId)!.getByRole("button", { name: "Enter" }).click();
      await until("the agent carries on after the sign-in", async () => (await stage(jobId)).status === "applied");
      assert.equal((await stage(jobId)).agent?.waiting, false);
      console.log("PASS a run stopped by a sign-in finishes by itself in the same tab");
    })(),
    (async () => {
      const jobId = await make("/jobs/extra", "Tester extra");
      assert.equal((await runHeld(jobId)).status, "blocked");
      assert.equal(await priorSubmission(u, (await stage(jobId)) as never), null, "nothing was sent, so nothing is claimed");
      await heldPage(jobId)!.getByLabel("Favourite test tool").fill("Playwright");
      await heldPage(jobId)!.getByLabel("Do you hold a forklift licence").fill("No");
      await until("the agent carries on after the answers", async () => (await stage(jobId)).status === "applied");
      const kept = (await Memory.find({ userId }).lean()).map((entry) => entry.questionPattern);
      assert.ok(kept.some((label) => /Favourite test tool/.test(label)));
      assert.ok(!kept.some((label) => /forklift/i.test(label)), "a personal declaration is never remembered");
      console.log("PASS answers typed in the tab finish the application, and only the ordinary one is remembered");
    })(),
    (async () => {
      const jobId = await make("/jobs/closed", "Tester closed");
      await runHeld(jobId);
      await heldPage(jobId)!.close();
      await until("a closed tab stops waiting", async () => (await stage(jobId)).agent?.waiting === false);
      assert.equal((await stage(jobId)).status, "approved");
      console.log("PASS closing the tab stops the wait and sends nothing");
    })(),
  ]);

  // A Continue that may have sent the application, then a gap: the tab stays with the applicant. Carrying on in that same tab finishes it once.
  // A closed tab, or a new run, never sends it again.
  {
    const beforeCarry = received;
    const carry = await make("/jobs/gap", "Tester carry");
    assert.equal((await runHeld(carry)).status, "uncertain");
    assert.equal((await stage(carry)).agent?.waiting, true);
    await heldPage(carry)!.getByLabel("Years of experience").fill("5");
    await until("the same tab finishes the application", async () => (await stage(carry)).status === "applied");
    assert.equal(received, beforeCarry + 2, "Continue once, then Submit once");
    console.log("PASS carrying on in the same tab after a Continue that may have sent finishes it once");

    const beforeClosed = received;
    const closed = await make("/jobs/gap-closed", "Tester closed gap");
    assert.equal((await runHeld(closed)).status, "uncertain");
    await heldPage(closed)!.close();
    await until("a closed uncertain tab stops waiting", async () => (await stage(closed)).agent?.waiting === false);
    assert.equal((await runHeld(closed)).status, "skipped");
    assert.equal((await agentRun.agentApplyJob({ jobId: closed, userId: u, mode: "submit", force: true, allowLocalUrls: true, browser })).status, "skipped");
    assert.equal(received, beforeClosed + 1, "only the Continue was sent");
    console.log("PASS after a Continue that may have sent, a closed tab or a new run never sends again");
  }

  const altered = await make("/jobs/resume", "Tester resume");
  const resumeHtml = "<p>Approved resume</p>";
  const locked = { answers: answers as never, coverLetter: "", applyUrl: `http://127.0.0.1:${port}/jobs/resume`, resumeHash: sha256(resumeHtml) };
  await Drafts.updateOne({ jobCandidateId: altered }, { $set: { resumeHtml: "<p>Another resume</p>", resumeHash: locked.resumeHash, payloadHash: hashApplicationPayload(locked) } });
  const countBefore = received;
  assert.equal((await runHeld(altered)).status, "failed");
  assert.equal(received, countBefore);
  await Drafts.updateOne({ jobCandidateId: altered }, { $set: { resumeHash: sha256("<p>Another resume</p>") } });
  assert.match((await agentRun.agentApplyJob({ jobId: altered, userId: u, mode: "submit", force: true, allowLocalUrls: true, browser })).reason, /changed after it was approved/);
  console.log("PASS a resume that differs from the approved one is never sent");

  const { lockResume } = await import("../../src/lib/auto-apply/resume-choice");
  const { CareerDocumentModel } = await import("../../src/lib/models/CareerDocument");
  const { DocumentVersionModel } = await import("../../src/lib/models/DocumentVersion");
  const applyAltered = () => agentRun.agentApplyJob({ jobId: altered, userId: u, mode: "submit", force: true, allowLocalUrls: true, browser });
  const designed = Buffer.from("%PDF-1.7 designed resume");
  const document = await CareerDocumentModel.create({ userId: u, kind: "resume", title: "Navy one-pager" });
  const version = await DocumentVersionModel.create({ userId: u, documentId: document._id, status: "published", n: 1, content: {}, design: {}, facts: {}, pdf: designed });
  await document.updateOne({ $set: { currentVersionId: version._id } });
  const chosen = await lockResume(u, String(document._id), {});
  assert.ok(chosen.resumePdf?.equals(designed) && chosen.resumeHash === sha256(designed) && chosen.resumeName === "Navy one-pager" && !chosen.note);
  assert.match((await lockResume(id().toString(), String(document._id), {})).note, /could not be used/, "another account's document is never attached");
  const { ownedResumeId } = await import("../../src/lib/auto-apply/resume-choice");
  assert.deepEqual([await ownedResumeId(u, String(document._id)), await ownedResumeId(id().toString(), String(document._id)), await ownedResumeId(u, id().toString()), await ownedResumeId(u, "")], [String(document._id), "", "", ""], "only a resume of their own is kept as the choice");
  const { resumeHash, resumePdf, ...rest } = chosen;
  const approvedPdf = { answers: answers as never, coverLetter: "", applyUrl: `http://127.0.0.1:${port}/jobs/resume`, resumeHash };
  await Drafts.updateOne({ jobCandidateId: altered }, { $set: { resumeHtml: rest.resumeHtml, resumePdf: Buffer.from("%PDF-1.7 swapped"), resumeHash, payloadHash: hashApplicationPayload(approvedPdf) } });
  assert.equal((await applyAltered()).status, "failed");
  assert.equal(received, countBefore);
  await Drafts.updateOne({ jobCandidateId: altered }, { $set: { resumePdf } });
  assert.equal((await applyAltered()).status, "submitted");
  console.log("PASS a designed resume is copied when it is chosen, sent as approved, and never swapped or borrowed from another account");

  const { requestAgentRun, takeAgentRequest } = await import("../../src/lib/auto-apply/worker");
  const waiting = await stage(altered);
  await requestAgentRun({ sessionId: waiting.sessionId.toString(), userId: u, mode: "submit" });
  assert.equal(await takeAgentRequest(id().toString()), null, "a worker only sees its own account");
  const taken = await Promise.all([takeAgentRequest(u), takeAgentRequest(u), takeAgentRequest(u)]);
  assert.equal(taken.filter(Boolean).length, 1);
  await Sessions.updateOne({ _id: waiting.sessionId }, { $set: { agentRequest: { mode: "submit", at: new Date(Date.now() - 24 * 3_600_000) } } });
  assert.equal(await takeAgentRequest(u), null);
  console.log("PASS one worker takes a request once, for its own account, and never a day-old one");

  // What a killed run leaves behind.
  const { recoverAbandoned, finishAgentRequest } = await import("../../src/lib/auto-apply/worker");
  const longAgo = new Date(Date.now() - 3_600_000);
  const [midFill, midSend, tabOpen] = [await make("/jobs/fill", "Tester fill"), await make("/jobs/send", "Tester send"), await make("/jobs/tab", "Tester tab")];
  await Jobs.updateMany({ _id: { $in: [midFill, midSend] } }, { $set: { "agent.running": true, "agent.at": longAgo } });
  await Jobs.updateOne({ _id: tabOpen }, { $set: { "agent.waiting": true, "agent.at": longAgo } });
  assert.ok((await claimSubmission({ userId: u, job: (await stage(midSend)) as never, payloadHash: "x" })).ok);
  await recoverAbandoned(u, { restarted: true });
  assert.deepEqual([(await stage(midFill)).agent?.running, (await stage(midFill)).agent?.status], [false, ""]);
  assert.deepEqual([(await stage(midSend)).agent?.running, (await stage(midSend)).agent?.status], [false, "uncertain"]);
  assert.equal((await stage(tabOpen)).agent?.waiting, false);
  assert.ok(await priorSubmission(u, (await stage(midSend)) as never), "one that may have been sent is never sent again");
  const resumed = await takeAgentRequest(u);
  assert.equal(resumed?.sessionId, (await stage(midFill)).sessionId.toString(), "the rest of the batch is asked for again");
  assert.equal(await takeAgentRequest(u), null);
  await recoverAbandoned(u, { restarted: true });
  assert.equal((await takeAgentRequest(u))?.sessionId, resumed?.sessionId, "a batch that never finished is picked up by the next worker");
  await finishAgentRequest(u, resumed!.sessionId);
  await recoverAbandoned(u, { restarted: true });
  assert.equal(await takeAgentRequest(u), null);
  console.log("PASS after a crash nothing stays in progress, nothing is sent twice, and the rest of the batch continues");

  // A Continue that sent the details, then a question the answers do not cover: the posting is never released to be sent again.
  const beforeGap = received;
  const gapped = await make("/jobs/gap-plain", "Tester gap");
  const gapRun = await agentApplyJob({ jobId: gapped, userId: u, mode: "submit" });
  assert.equal(gapRun.status, "uncertain", JSON.stringify(gapRun));
  assert.match(gapRun.reason, /may have/i);
  assert.equal(received, beforeGap + 1);
  assert.equal((await agentApplyJob({ jobId: gapped, userId: u, mode: "submit", force: true })).status, "skipped");
  assert.equal((await agentApplyJob({ jobId: await make("/jobs/gap-plain", "Tester gap"), userId: u, mode: "submit", force: true })).status, "skipped");
  assert.equal(received, beforeGap + 1);
  console.log("PASS a Continue that sent the details and then stopped at a gap is uncertain, and is never sent again");

  // Switching to "I do it myself" or "fills in, I send" mid-run stops the agent before anything is pressed.
  const switching = await make("/jobs/switch", "Tester switch");
  switchSession = (await Jobs.findById(switching).lean())!.sessionId;
  const beforeSwitch = received;
  const switched = await agentApplyJob({ jobId: switching, userId: u, mode: "submit" });
  assert.notEqual(switched.status, "submitted");
  assert.match(switched.reason, /nothing was sent/i);
  assert.equal(received, beforeSwitch);
  const switchingNext = await make("/jobs/switch-next", "Tester switch next");
  switchSession = (await Jobs.findById(switchingNext).lean())!.sessionId;
  const switchedNext = await agentApplyJob({ jobId: switchingNext, userId: u, mode: "submit" });
  assert.notEqual(switchedNext.status, "submitted");
  assert.match(switchedNext.reason, /nothing was sent/i);
  assert.equal(received, beforeSwitch);
  console.log("PASS a session whose apply mode changes mid-run sends nothing further, before Submit or Continue");

  const withdrawn = await make("/jobs/withdrawn", "Tester withdrawn");
  await Jobs.updateOne({ _id: withdrawn }, { $set: { status: "needs_review" } });
  const beforeWithdrawn = received;
  assert.notEqual((await runHeld(withdrawn)).status, "submitted");
  assert.equal(received, beforeWithdrawn);
  console.log("PASS an application whose approval was withdrawn is never sent");

  // Item 2: a draft approved before its resume was locked has no resumeHash. Its resume would be rendered from the profile at send time, so it is refused.
  {
    const unlocked = await make("/jobs/unlocked", "Tester unlocked");
    const unlockedDraft = await Drafts.findOne({ jobCandidateId: unlocked });
    await Drafts.updateOne({ _id: unlockedDraft!._id }, { $set: { resumeHtml: "", resumeHash: "", payloadHash: hashApplicationPayload({ answers: answers as never, coverLetter: "", applyUrl: unlockedDraft!.applyUrl }) } });
    const beforeUnlocked = received;
    const refusedUnlocked = await runHeld(unlocked);
    assert.equal(refusedUnlocked.status, "skipped", JSON.stringify(refusedUnlocked));
    assert.match(refusedUnlocked.reason, /prepare .*again|prepared before/i);
    assert.equal(received, beforeUnlocked, "nothing is sent from a draft without a locked resume");
    assert.match((await Jobs.findById(unlocked).lean())?.lastError || "", /prepare .*again|prepared before/i, "the applicant is told what to do");
    console.log("PASS a draft approved before its resume was locked is refused, and the applicant is told to prepare it again");
  }

  // Item 4: a password change, a password reset or sign-out everywhere stops approved work; one device signing out does not.
  {
    const { revokeSession } = await import("../../src/lib/auth-session");
    const { approvePreparedJob } = await import("../../src/lib/auto-apply/approval");
    const { claimOwnedStalledRun } = await import("../../src/lib/auto-apply/sweep");
    const { isCancelled } = await import("../../src/lib/auto-apply/engine");
    const { expireStaleApprovals } = await import("../../src/lib/auto-apply/session-version");
    reply = "thanks";
    const bump = () => UserModel.collection.updateOne({ _id: userId }, { $inc: { sessionVersion: 1 } });

    const oneDevice = await make("/jobs/one-device", "Tester one device");
    await revokeSession({ userId: u, username: u, version: 0, jti: id().toString(), expiresAt: Math.floor(Date.now() / 1000) + 3600 } as never);
    assert.equal((await runHeld(oneDevice)).status, "submitted", "signing out of one device does not stop approved work");
    console.log("PASS signing out of one device leaves approved work alone");

    const changed = await make("/jobs/password-changed", "Tester changed");
    await bump();
    const beforeChanged = received;
    const stopped = await runHeld(changed);
    assert.notEqual(stopped.status, "submitted");
    assert.match(stopped.reason, /password|signed out everywhere/i);
    assert.equal(received, beforeChanged, "nothing is sent once the password has changed");
    console.log("PASS an approval given before a password change is never sent");

    // A stale approval goes back to review. Starting the agent must never re-approve it on the person's behalf.
    const after = (await Jobs.findById(changed).lean())!;
    assert.equal(after.status, "prepared", "the application waits to be reviewed and approved again");
    const restarted = await make("/jobs/restarted", "Tester restarted");
    await bump();
    const restartedSession = String((await Jobs.findById(restarted).lean())!.sessionId);
    assert.equal(await expireStaleApprovals(restartedSession, u), 1, "a start sends the stale approval back to review");
    assert.equal((await Jobs.findById(restarted).lean())!.status, "prepared");
    assert.notEqual((await runHeld(restarted)).status, "submitted", "nothing is sent until it is approved again");
    console.log("PASS a stale approval goes back to review and is never re-approved by starting the agent");

    // Approving again after the change also works: the job is prepared again and approved under the current version.
    const reapproved = await make("/jobs/reapproved", "Tester reapproved");
    await Jobs.updateOne({ _id: reapproved }, { $set: { status: "prepared" } });
    await Drafts.updateOne({ jobCandidateId: reapproved }, { $set: { approvedAt: null } });
    assert.equal((await approvePreparedJob({ jobId: reapproved, userId: u })).ok, true);
    assert.equal((await runHeld(reapproved)).status, "submitted", "approving again after the change works");
    console.log("PASS approving again after a password change works");

    // A search started before the change is stopped, and the sweep does not carry it on.
    const search = await Sessions.create({ userId, status: "preparing", filters: {}, run: { id: "run-before-change", phase: "preparing", userVersion: 0, startedAt: new Date(Date.now() - 3_600_000), updatedAt: new Date(Date.now() - 3_600_000) } } as never) as unknown as { _id: mongoose.Types.ObjectId };
    assert.equal(await isCancelled(String(search._id), "run-before-change"), true, "a running search stops once the version has changed");
    assert.equal(await claimOwnedStalledRun(String(search._id), u), null, "the sweep does not carry on a search from before the change");
    const ended = await Sessions.findById(search._id).lean();
    assert.notEqual(ended?.run?.phase, "preparing");
    assert.match(ended?.run?.message || "", /password|signed out everywhere/i);
    console.log("PASS a search started before a password change is stopped, and the sweep does not carry it on");
  }
  await chrome.close();
  server.close();
  server.closeAllConnections();
}

main().then(() => mongoose.disconnect()).then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
