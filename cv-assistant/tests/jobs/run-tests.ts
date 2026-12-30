/** Tracker, account and session routes against a disposable MongoDB on this machine (TEST_MONGO_URI). No model is called. Run with `npm run test:jobs`. */
import { readMoney } from "../../src/lib/money";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

const uri = process.env.TEST_MONGO_URI || "";
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri)) { console.error("Set TEST_MONGO_URI to a disposable MongoDB on this machine."); process.exit(1); }
process.env.MONGO_URI = uri;
process.env.JWT_SECRET ||= "test-only-secret-0123456789-0123456789";

const root = path.join(__dirname, "../..");
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

async function main() {
  // Work a route leaves for after its response. There is no web server here, so it is collected and run by hand.
  const later: Array<() => unknown> = [];
  Object.defineProperty(createRequire(__filename)("next/server"), "after", { value: (task: () => unknown) => later.push(task), configurable: true, writable: true });
  const { connectToDatabase } = await import("../../src/lib/db");
  const { signAuthToken } = await import("../../src/lib/auth");
  const { UserModel } = await import("../../src/lib/models/User");
  const { JobLeadModel } = await import("../../src/lib/models/JobLead");
  const { AutoApplyMemoryModel } = await import("../../src/lib/models/AutoApplyMemory");
  const jobs = await import("../../src/app/api/jobs/route");
  const one = await import("../../src/app/api/jobs/[id]/route");
  const account = await import("../../src/app/api/account/route");
  const password = await import("../../src/app/api/account/password/route");
  const sessions = await import("../../src/app/api/account/sessions/route");
  const exporter = await import("../../src/app/api/account/export/route");
  const answers = await import("../../src/app/api/account/answers/route");
  const { trackApplied, untrackApplied } = await import("../../src/lib/jobs/tracker");
  const { buildAtsReport } = await import("../../src/lib/jobs/ats-report");
  const { groundQuestions } = await import("../../src/lib/jobs/interview-prep");
  const { recordSearchLead } = await import("../../src/lib/career/search-persistence");
  const { userOwnedModels } = await import("../../src/lib/account/data");
  await connectToDatabase();
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const person = async (name: string) => {
    const user = await UserModel.create({ username: `${name}${Date.now() % 1e8}`, passwordHash: await bcrypt.hash("first-password", 4), profile: { name } });
    return { id: String(user._id), username: user.username, token: signAuthToken({ userId: String(user._id), username: user.username, version: 0 }) };
  };
  const a = await person("ann");
  const b = await person("bob");
  type Who = { token: string };
  const call = async (handler: (req: NextRequest, context: never) => Promise<Response>, who: Who | null, body?: unknown, id = "", query = "", method = body === undefined ? "GET" : "POST") => {
    const req = new NextRequest(`http://localhost/api/x${query}`, { method, headers: who ? { cookie: `auth_token=${who.token}` } : {}, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const res = await handler(req, { params: Promise.resolve({ id }) } as never);
    const raw = await res.text();
    return { status: res.status, json: raw ? JSON.parse(raw) : {}, raw, cookie: res.headers.get("set-cookie") || "" };
  };

  assert.equal((await call(jobs.GET, null)).status, 401);
  const added = await call(jobs.POST, a, { title: "Engineer", company: "Acme", url: "https://acme.example/jobs/1?utm_source=x" });
  assert.equal(added.status, 201);
  const id = added.json.job._id as string;
  const again = await call(jobs.POST, a, { title: "Engineer", company: "Acme", url: "https://www.acme.example/jobs/1" });
  assert.deepEqual([again.status, again.json.already, again.json.job._id], [200, true, id]);
  assert.equal((await call(jobs.POST, a, { title: "X", url: "javascript:alert(1)" })).status, 400);
  assert.equal((await call(jobs.POST, a, { company: "No title" })).status, 400);
  console.log("PASS a job is tracked once, however often it is added, and unsafe links are refused");

  for (const link of ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:3100/api/account"]) {
    assert.equal((await call(jobs.POST, b, { title: "Private", applyUrl: link })).status, 400, link);
    assert.equal((await call(jobs.POST, b, { title: "Private", url: link })).status, 400, link);
  }
  assert.match((await call(jobs.POST, b, { title: "x".repeat(201) })).json.error, /200 characters/);
  console.log("PASS a new job refuses private addresses and says when the title is too long");

  const typedRoute = await import("../../src/app/api/profile/route");
  const typed = await person("typed");
  for (const name of [5, ["a"], { a: 1 }, true]) assert.equal((await call(typedRoute.PUT, typed, { name }, "", "", "PUT")).status, 400, JSON.stringify(name));
  assert.equal((await call(typedRoute.GET, typed)).json.profile.name, "typed", "a refused save keeps what was there");
  console.log("PASS a profile field that is not text is refused, not cleared");
  for (const bad of ["ann", "ann@", "ann@host", "a b@example.com"]) assert.equal((await call(typedRoute.PUT, typed, { email: bad }, "", "", "PUT")).status, 400, bad);
  assert.equal((await call(typedRoute.PUT, typed, { email: "ann@example.com", workEmail: "" }, "", "", "PUT")).status, 200);
  // A value saved before the check does not block every later save.
  await UserModel.updateOne({ _id: (await UserModel.findOne({ "profile.email": "ann@example.com" }))!._id }, { $set: { "profile.email": "old value" } });
  const typedRevision = (await call(typedRoute.GET, typed)).json.revision;
  assert.equal((await call(typedRoute.PUT, typed, { name: "typed", email: "old value", baseRevision: typedRevision }, "", "", "PUT")).status, 200);
  console.log("PASS a new email address has to look like one");

  const applied = await call(one.PATCH, a, { stage: "applied" }, id);
  assert.match(applied.json.job.track.followUpOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await call(jobs.POST, a, { title: "Engineer", url: "https://acme.example/jobs/1" })).json.job.track.stage, "applied", "tracking again never moves a job backwards");
  const noted = await call(one.PATCH, a, { notes: "Spoke to Sam", followUpOn: null }, id);
  assert.deepEqual([noted.json.job.track.notes, noted.json.job.track.followUpOn, noted.json.job.track.stage], ["Spoke to Sam", null, "applied"]);
  assert.deepEqual((await call(one.PATCH, a, { stage: "interview" }, id)).json.job.track.history.map((entry: { stage: string }) => entry.stage), ["saved", "applied", "interview"]);
  assert.equal((await call(one.PATCH, a, { userId: b.id }, id)).status, 400);
  console.log("PASS stages, notes, reminders and history are kept");

  for (const [handler, body] of [[one.GET, undefined], [one.PATCH, { notes: "x" }], [one.DELETE, {}]] as const) assert.equal((await call(handler as never, b, body, id)).status, 404);
  assert.equal((await call(one.GET, a, undefined, "not-an-id")).status, 404);
  assert.equal((await call(jobs.GET, b)).json.jobs.length, 0);
  console.log("PASS another account cannot read, change or remove a job");

  const result = { id: "r", dedupeKey: "seek|dev", duplicateGroupKey: "g", source: "seek", title: "Dev", company: "Beta", location: "Perth", postedText: "", snippet: "s", listingUrl: "https://seek.example/2", applicationUrl: "https://seek.example/2", applicationUrlType: "listing", searchQueryMatch: "strong" } as never;
  const campaign = String(new mongoose.Types.ObjectId());
  assert.equal((await recordSearchLead(a.id, campaign, result)).isNew, true);
  assert.equal((await recordSearchLead(a.id, campaign, result)).isNew, false);
  const raced = await Promise.all(Array.from({ length: 8 }, () => recordSearchLead(b.id, campaign, { ...result, dedupeKey: "seek|raced" })));
  assert.equal(raced.filter((item) => item.isNew).length, 1, "searches that find one job at the same moment save it once and none of them fails");
  assert.equal(new Set(raced.map((item) => String(item.lead._id))).size, 1);
  await JobLeadModel.deleteOne({ userId: b.id, dedupeKey: "seek|raced" });
  assert.equal((await call(jobs.GET, a)).json.jobs.length, 1, "a search result is not tracked until the person chooses it");
  const fromSearch = await call(jobs.POST, a, { leadKey: "seek|dev", title: "Dev" });
  assert.equal(await JobLeadModel.countDocuments({ userId: a.id }), 2);
  await call(one.DELETE, a, {}, fromSearch.json.job._id);
  assert.equal(await JobLeadModel.countDocuments({ userId: a.id }), 2, "untracking keeps the search result");
  const warn = console.warn;
  console.warn = (...args: unknown[]) => assert.fail(String(args[0]));
  await trackApplied(a.id, { title: "Dev", company: "Beta", url: "https://seek.example/2", dedupeKey: "seek|dev" });
  await trackApplied(a.id, { title: "Dev", company: "Beta", url: "https://seek.example/2", dedupeKey: "seek|dev" });
  console.warn = warn;
  const list = (await call(jobs.GET, a)).json.jobs;
  assert.deepEqual([list.length, list.find((job: { title: string }) => job.title === "Dev").track.stage], [2, "applied"]);
  console.log("PASS search results stay out of the tracker until chosen, and Auto Apply records what it sent once");

  await AutoApplyMemoryModel.create({ userId: b.id, scope: "reusable_profile", questionPattern: "Notice?", answer: "4 weeks" });
  const mine = await AutoApplyMemoryModel.create({ userId: a.id, scope: "reusable_profile", questionPattern: "Salary?", answer: "100" });
  assert.equal((await call(answers.PATCH, b, { id: String(mine._id), answer: "1" })).status, 404);
  assert.equal((await call(answers.PATCH, a, { id: String(mine._id), answer: "120" })).status, 200);
  const file = await call(exporter.GET, a);
  assert.ok(file.json.JobLead.length === 2 && file.json.AutoApplyMemory[0].answer === "120");
  assert.ok(!/passwordHash|\$2[aby]\$|4 weeks/.test(file.raw), "the export has no password hash and nothing of anyone else's");
  assert.equal((await call(answers.DELETE as never, a, undefined, "", `?id=${mine._id}`, "DELETE")).status, 200);
  console.log("PASS remembered answers can be changed and forgotten, and the export holds only the account's own data");

  const phone = { token: a.token };
  assert.equal((await call(password.POST, a, { current: "wrong", next: "second-password" })).status, 403);
  const changed = await call(password.POST, a, { current: "first-password", next: "second-password" });
  assert.equal(changed.status, 200);
  a.token = changed.cookie.match(/auth_token=([^;]+)/)![1];
  assert.equal((await call(jobs.GET, phone)).status, 401, "other devices are signed out");
  assert.equal((await call(jobs.GET, a)).status, 200, "this device stays signed in");
  const old = { token: a.token };
  a.token = (await call(sessions.DELETE as never, a, undefined, "", "", "DELETE")).cookie.match(/auth_token=([^;]+)/)![1];
  assert.deepEqual([(await call(jobs.GET, old)).status, (await call(jobs.GET, a)).status], [401, 200]);
  console.log("PASS changing the password or signing out everywhere ends every other session");

  const profileRoute = await import("../../src/app/api/profile/route");
  const save = (body: unknown) => call(profileRoute.PUT, b, body, "", "", "PUT");
  assert.equal((await save({ projects: [null] })).status, 400);
  assert.equal((await save({ experiences: [{ role: "Nurse", createdAt: "not a date" }] })).status, 400);
  const legacyWarning = (await save({ major: "Legacy edit" })).json.warning;
  assert.match(legacyWarning, /without a profile revision/i);
  assert.equal((await save({ major: "Legacy edit" })).status, 428, "once a profile is saved, a save without its revision is refused, even an unchanged one");
  const initialRevision = (await call(profileRoute.GET, b)).json.revision;
  const currentSave = await save({ major: "Current edit", baseRevision: initialRevision });
  assert.equal(currentSave.status, 200);
  assert.ok(!("warning" in currentSave.json));
  const staleSave = await save({ major: "Stale edit", baseRevision: initialRevision });
  assert.equal(staleSave.status, 409);
  assert.match(staleSave.json.error, /changed in another tab or device/i);
  assert.equal(staleSave.json.profile.major, "Current edit", "a 409 carries the latest saved profile");
  assert.equal(staleSave.json.revision, (await call(profileRoute.GET, b)).json.revision, "and its revision");
  assert.equal((await save({ major: "No revision" })).status, 428);
  const { revision } = (await call(profileRoute.GET, b)).json;
  const both = await Promise.all(["One", "Two"].map((major) => save({ major, baseRevision: revision })));
  assert.ok(both.filter((item) => item.status === 200).every((item) => !("warning" in item.json)));

  assert.deepEqual(both.map((one) => one.status).sort(), [200, 409], "of two saves from the same page state, one is told about the other");
  const sameState = (await call(profileRoute.GET, b)).json.revision;
  const pair = await Promise.all([save({ school: "Monash", baseRevision: sameState }), save({ skills: "Go", baseRevision: sameState })]);
  assert.deepEqual(pair.map((item) => item.status).sort(), [200, 409], "two saves from the same page state: the second is told the profile changed");
  const latest = pair.find((item) => item.status === 409)!.json;
  // Either save can land first, so the test follows whichever one did.
  const schoolWon = pair[0].status === 200;
  assert.equal(schoolWon ? latest.profile.school : latest.profile.skills, schoolWon ? "Monash" : "Go", "the 409 carries the save that landed");
  const retry: Record<string, string> = schoolWon ? { skills: "Go" } : { school: "Monash" };
  assert.equal((await save({ ...latest.profile, ...retry, baseRevision: latest.revision })).status, 200);
  const merged = (await call(profileRoute.GET, b)).json.profile;
  assert.deepEqual([merged.school, merged.skills], ["Monash", "Go"], "once the page merges and saves again, both fields survive");
  console.log("PASS overlapping profile saves never lose text, and a malformed item is refused");

  const { loadUserContextSnapshot } = await import("../../src/lib/career/context");
  assert.equal((await Promise.all([1, 2, 3, 4].map(() => loadUserContextSnapshot(b.id)))).length, 4);

  const found = { ...(result as object), dedupeKey: "seek:77", listingUrl: "https://www.seek.example/job/77?ref=x", applicationUrl: "" } as never;
  await recordSearchLead(b.id, campaign, found);
  const lead = (await JobLeadModel.findOne({ userId: b.id, dedupeKey: "seek:77" }))!;
  assert.equal((await call(one.PATCH, b, { description: "A long pasted description" }, String(lead._id))).json.job.track?.stage, undefined);
  assert.equal((await call(jobs.GET, b, undefined, "", "?scope=found")).json.jobs.length, 1, "correcting a search result does not hide it");
  const clicks = await Promise.all([1, 2, 3, 4].map(() => call(jobs.POST, b, { title: "Dev", url: "https://seek.example/job/77" })));
  assert.deepEqual(clicks.map((one) => one.json.already).sort(), [false, true, true, true]);
  assert.equal((await call(jobs.POST, b, { title: "Other", url: "https://seek.example/job/778" })).json.already, false, "a longer number is another job");
  const tracked = (await call(jobs.GET, b)).json.jobs.filter((job: { title: string }) => job.title === "Dev");
  // The stage history is on the job page, not in the list, so the history is read from the job itself.
  assert.deepEqual([tracked.length, tracked[0]._id], [1, String(lead._id)], "the link and the search result are one job, tracked once");
  assert.equal((await call(one.GET, b, undefined, String(lead._id))).json.job.track.history.length, 1, "the job records one move to Saved");
  assert.equal((await call(one.PATCH, b, { followUpOn: "2026-13-45" }, String(lead._id))).status, 400);
  console.log("PASS a job added by link joins its search result, repeats are recorded once, and an untracked job stays listed");

  const { enrichLead } = await import("../../src/lib/career/market-analyst");
  const pasted = "The whole advert as the person pasted it. ".repeat(20);
  await JobLeadModel.updateOne({ _id: lead._id }, { $set: { canonicalJobDescription: pasted, salaryText: "$90k", listingUrl: "", applicationUrl: "" } });
  await enrichLead(b.id, String(lead._id));
  const kept = (await JobLeadModel.findById(lead._id))!;
  assert.deepEqual([kept.canonicalJobDescription, kept.salaryText], [pasted, "$90k"]);
  console.log("PASS checking the fit keeps the description and salary the person added");

  const { AutoApplyJobCandidateModel } = await import("../../src/lib/models/AutoApplyJobCandidate");
  const { AutoApplyApplicationDraftModel } = await import("../../src/lib/models/AutoApplyApplicationDraft");
  const review = await import("../../src/app/api/auto-apply/job/[jobId]/route");
  const sessionId = new mongoose.Types.ObjectId();
  const candidate = await AutoApplyJobCandidateModel.create({ userId: b.id, sessionId, dedupeKey: "x", title: "Dev", company: "Beta", status: "needs_input" } as never) as unknown as { _id: unknown };
  const ids = ["q1", "q2", "q3", "q4"];
  await AutoApplyApplicationDraftModel.create({ userId: b.id, sessionId, jobCandidateId: candidate._id, answers: ids.map((questionId) => ({ questionId, label: questionId, type: "text", category: "other", required: true, value: "", needsInput: true })) } as never);
  const answer = (questionId: string) => {
    const req = new NextRequest("http://localhost/api/x", { method: "PATCH", headers: { cookie: `auth_token=${b.token}` }, body: JSON.stringify({ answers: [{ questionId, value: `answer ${questionId}` }] }) });
    return review.PATCH(req, { params: Promise.resolve({ jobId: String(candidate._id) }) });
  };
  assert.deepEqual((await Promise.all(ids.map(answer))).map((res) => res.status), [200, 200, 200, 200]);
  const draft = (await AutoApplyApplicationDraftModel.findOne({ jobCandidateId: candidate._id }).lean())!;
  assert.deepEqual((draft.answers as Array<{ value: string }>).map((entry) => entry.value), ids.map((id) => `answer ${id}`));
  assert.equal((await AutoApplyJobCandidateModel.findById(candidate._id).lean())!.status, "prepared");
  console.log("PASS answers saved at the same moment are all kept");

  assert.equal((await call(account.DELETE, a, { password: "second-password", confirm: "someone" })).status, 400);
  assert.equal((await call(account.DELETE, a, { password: "first-password", confirm: a.username })).status, 403);
  assert.equal((await call(account.DELETE, a, { password: "second-password", confirm: a.username })).status, 200);
  for (const model of userOwnedModels()) assert.equal(await model.countDocuments({ userId: a.id }), 0, model.modelName);
  assert.equal(await UserModel.countDocuments({ _id: a.id }), 0);
  assert.equal(await AutoApplyMemoryModel.countDocuments({ userId: b.id }), 1);
  assert.equal((await call(jobs.GET, a)).status, 401);
  const { sweepDeletedAccount } = await import("../../src/lib/account/data");
  assert.ok(later.length >= 1, "a later pass is planned");
  await AutoApplyMemoryModel.create({ userId: a.id, scope: "reusable_profile", questionPattern: "Late?", answer: "written by work that was still running" });
  await sweepDeletedAccount(a.id, [5]);
  assert.equal(await AutoApplyMemoryModel.countDocuments({ userId: a.id }), 0);
  const elsewhere = await person("cam");
  assert.equal((await call(jobs.GET, elsewhere)).status, 200);
  await UserModel.updateOne({ _id: elsewhere.id }, { $set: { sessionVersion: 1 } });
  assert.equal((await call(jobs.POST, elsewhere, { title: "X" })).status, 401, "a change checks the database, not this server's memory");
  console.log("PASS deleting an account removes everything it owns, now and from work still running, and nothing else");

  const dee = await person("dee");
  const role = { title: "Analyst", company: "Orbit", url: "https://orbit.example/jobs/7", applyUrl: "", dedupeKey: "" };
  const track = async () => (await JobLeadModel.findOne({ userId: dee.id, title: "Analyst" }).lean())?.track;
  await trackApplied(dee.id, role);
  assert.equal((await track())?.stage, "applied");
  const sydney = (await track())?.appliedAt as Date;
  assert.equal((await track())?.followUpOn, new Date(sydney.getTime() + 7 * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }));
  await untrackApplied(dee.id, role);
  assert.deepEqual([(await track())?.stage, (await track())?.appliedAt ?? null, (await track())?.followUpOn ?? null], ["saved", null, null]);
  await JobLeadModel.updateOne({ userId: dee.id, title: "Analyst" }, { $set: { "track.stage": "interview" } });
  await trackApplied(dee.id, role);
  assert.equal((await track())?.stage, "interview");
  await untrackApplied(dee.id, role);
  assert.equal((await track())?.stage, "interview");
  assert.equal(await JobLeadModel.countDocuments({ userId: dee.id }), 1);
  console.log("PASS undoing an application puts the tracker back, and marking one sent never undoes an interview");

  const registry = fs.readFileSync(path.join(root, "src/lib/models/registry.ts"), "utf8");
  for (const name of fs.readdirSync(path.join(root, "src/lib/models"))) if (name !== "registry.ts") assert.ok(registry.includes(`"./${name.replace(/\.ts$/, "")}"`), `${name} is missing from registry.ts, so account export and deletion would skip it`);
  for (const route of walk(path.join(root, "src/app/api")).filter((name) => name.endsWith("route.ts") && !name.includes("/api/auth/") && !name.includes("[...path]") && !name.endsWith("/api/cron/sweep/route.ts") /* called by the schedule, behind CRON_SECRET (tests/cron) */)) {
    const source = fs.readFileSync(route, "utf8");
    assert.ok(!/getAuthFromCookies/.test(source) && /getSession|requireAutoApplyAuth|withSession/.test(source), `${route} must check the session, not only the token`);
  }
  console.log("PASS every model is covered by export and deletion, and every route checks the live session");

  const keywords = [{ term: "React", must: true, aliases: ["ReactJS"] }, { term: "Go", must: true, aliases: [] }, { term: "Terraform", must: false, aliases: [] }];
  const report = buildAtsReport({ keywords, basis: "ai", resumeText: "Built ReactJS apps for Google", profileText: "Built ReactJS apps for Google. Terraform modules." });
  assert.deepEqual([report.score, report.mustScore, report.matched.map((k) => k.term), report.addable.map((k) => k.term), report.gaps.map((k) => k.term)], [33, 50, ["React"], ["Terraform"], ["Go"]]);
  const counts = (term: string, text: string) => buildAtsReport({ keywords: [{ term, must: true, aliases: [] }], basis: "ai", resumeText: text, profileText: text }).matched.length;
  for (const [term, text] of [["Go", "Willing to go above and beyond"], ["Go", "Go above and beyond"], ["R", "Supported R&D staff."], ["C", "Reported to C-level staff."], ["Swift", "Gave a swift response"], ["Excel", "Staff who excel at service."], ["REST", "Took rest breaks."]]) assert.equal(counts(term, text), 0, `${term} is not in "${text}"`);
  for (const [term, text] of [["Go", "Skills: Go, Python"], ["go", "Built services in Go."], ["R", "Python, R and SQL"], ["C", "Firmware in C"], ["Excel", "word, excel and powerpoint"], ["Excel", "Reports in Excel."], ["REST", "Designed REST APIs"], ["Node", "Node\nReact"], ["C++", "Wrote C++"]]) assert.equal(counts(term, text), 1, `${term} is in "${text}"`);
  for (const words of ["Led forty people", "Cut costs by half"]) assert.equal(groundQuestions([{ question: "Q", why: "", kind: "role", sourceIds: ["E1"], situation: words, task: "", action: "", result: "", gap: "" }], new Map([["E1", "Led a team of 4 people"]]))[0].situation, "");
  const [question] = groundQuestions([{ question: "Q", why: "", kind: "role", sourceIds: ["E1", "E9"], situation: "Led 4 people", task: "", action: "Cut costs", result: "Saved 30%", gap: "" }], new Map([["E1", "Led a team of 4 people and cut costs"]]));
  assert.deepEqual([question.sourceIds, question.situation, question.action, question.result], [["E1"], "Led 4 people", "Cut costs", ""]);
  assert.deepEqual(["160,000 AUD", "$160k", "", "about 160"].map(readMoney), [160_000, 160_000, 0, Number.NaN]);
  // Names of tools, technologies and organisations need the CV, the job advert or the question behind them, as figures do.
  const named = (action: string, job = "") => groundQuestions([{ question: "Tell me about a deployment", why: "", kind: "technical", sourceIds: ["E1"], situation: "", task: "", action, result: "", gap: "" }], new Map([["E1", "Led a team of 4 engineers at Acme"]]), job)[0].action;
  assert.equal(named("I deployed on Kubernetes with Terraform"), "", "tools the person never used are blanked");
  assert.equal(named("I joined Globex as a contractor"), "", "an employer the CV does not name is blanked");
  assert.equal(named("Led a team of 4 engineers at Acme, shipping on time"), "Led a team of 4 engineers at Acme, shipping on time", "names the CV holds are kept");
  assert.equal(named("On Tuesday I ran the standup, then wrote the Monday report", ""), "On Tuesday I ran the standup, then wrote the Monday report", "days and ordinary capitals are not names");
  assert.equal(named("I want this role because the Kubernetes platform work is what I enjoy", "Build the Kubernetes platform."), "I want this role because the Kubernetes platform work is what I enjoy", "names in the advert are about wanting the job");
  console.log("PASS the keyword report never matches inside a word, and interview notes drop figures the CV does not hold");
  const { CareerDocumentModel } = await import("../../src/lib/models/CareerDocument");
  const { DocumentVersionModel } = await import("../../src/lib/models/DocumentVersion");
  const { figures, againstTarget } = await import("../../src/lib/jobs/offer");
  const c = await person("cass");
  const e = await person("eli");
  const sentJob = (await call(jobs.POST, c, { title: "Sent record role", company: "Harbour Co", stage: "applied" })).json.job;
  const made = await CareerDocumentModel.create({ userId: c.id, kind: "resume", title: "Data resume" });
  const version = await DocumentVersionModel.collection.insertOne({ documentId: made._id, userId: made.userId, n: 3, status: "published" });
  await CareerDocumentModel.updateOne({ _id: made._id }, { $set: { currentVersionId: version.insertedId } });
  const picked = await call(one.PATCH, c, { sentResume: { documentId: String(made._id) }, sentLetter: { name: "Harbour letter.pdf" } }, sentJob._id);
  assert.deepEqual([picked.json.job.track.resume.name, picked.json.job.track.resume.hash, picked.json.job.track.letter.hash], ["Data resume, version 3", `doc:${version.insertedId}`, "text:harbour letter.pdf"]);
  const theirs = (await call(jobs.POST, e, { title: "Other role", company: "Elsewhere", stage: "applied" })).json.job;
  assert.equal((await call(one.PATCH, e, { sentResume: { documentId: String(made._id) } }, theirs._id)).status, 400, "another account's document");
  assert.equal((await call(one.PATCH, c, { sentLetter: { documentId: String(made._id) } }, sentJob._id)).status, 400, "a resume is not a letter");
  assert.equal((await call(one.PATCH, c, { sentResume: null }, sentJob._id)).json.job.track.resume, null);
  const terms = { salary: 112_000, includesSuper: true, superRate: 12, bonus: 5_000, extras: 0, leaveDays: 20, hours: 38, note: "Hybrid" };
  assert.equal((await call(one.PATCH, c, { offer: terms }, sentJob._id)).json.job.track.offer.salary, 112_000);
  assert.equal((await call(one.PATCH, c, { offer: { ...terms, hours: 0 } }, sentJob._id)).status, 400);
  assert.equal((await call(one.PATCH, c, { offer: null }, sentJob._id)).json.job.track.offer, null);
  assert.deepEqual(figures(terms), { base: 100_000, superPaid: 12_000, total: 117_000, perHour: 54.82 });
  assert.equal(figures({ ...terms, includesSuper: false, salary: 100_000 }).total, 117_000);
  const { superRateFromText, SUPER_RATE } = await import("../../src/lib/jobs/offer");
  // A cleared super box must not save 0%: it means the compulsory rate. A typed 0 is still 0.
  assert.deepEqual([superRateFromText(""), superRateFromText("   "), superRateFromText("0"), superRateFromText("11.5"), superRateFromText("40")], [SUPER_RATE, SUPER_RATE, 0, 11.5, 40]);
  assert.deepEqual([superRateFromText("abc"), superRateFromText("41"), superRateFromText("-1")], [null, null, null], "junk and out-of-range rates are refused");
  assert.deepEqual([againstTarget(90_000, 100_000, 120_000), againstTarget(110_000, 100_000, 120_000), againstTarget(110_000, 0, 0)], ["$10,000 below the bottom of your range", "Within your range", ""]);
  console.log("PASS what was sent is recorded only from your own documents, and offers are compared on the same terms");

  const { silentDays } = await import("../../src/lib/jobs/silent");
  const waited = (track: object) => silentDays({ track } as never, Date.parse("2026-12-24T00:00:00Z"));
  assert.deepEqual([waited({ stage: "applied", appliedAt: "2026-12-01T00:00:00Z" }), waited({ stage: "applied", appliedAt: "2026-12-20T00:00:00Z" }), waited({ stage: "interview", appliedAt: "2026-11-01T00:00:00Z" }), waited({ stage: "applied", appliedAt: "2026-11-01T00:00:00Z", interviewAt: "2026-12-30T00:00:00Z" })], [23, 0, 0, 0]);
  console.log("PASS a silent application is marked only while nothing has come back");

  const { bookmarklet, readShared } = await import("../../src/lib/jobs/bookmarklet");
  const opened: string[] = [];
  const posting = { "@type": "JobPosting", title: "Ranger", hiringOrganization: { name: "Parks & Co" }, jobLocation: { address: { addressLocality: "Hobart", addressRegion: "TAS" } }, description: "<p>Walk the tracks.</p><ul><li>Fix signs &amp; steps</li></ul>" };
  const page = { title: "Careers", querySelectorAll: () => [{ textContent: "not json" }, { textContent: JSON.stringify({ "@graph": [posting] }) }], querySelector: () => null, body: { innerText: "whole page" } };
  const run = new Function("document", "window", "location", decodeURIComponent(bookmarklet("https://app.example").slice("javascript:".length)));
  run(page, { getSelection: () => "", open: (url: string) => opened.push(url) }, { href: "https://jobs.example.com/ranger?id=1#apply" });
  assert.ok(opened[0].startsWith("https://app.example/jobs/save#job="));
  const got = readShared(new URL(opened[0]).hash)!;
  assert.deepEqual([got.title, got.company, got.location, got.url], ["Ranger", "Parks & Co", "Hobart, TAS", "https://jobs.example.com/ranger?id=1#apply"]);
  assert.match(got.description, /Walk the tracks\.\n+Fix signs & steps/);
  assert.equal(readShared("#job=%7Bbroken"), null);
  assert.equal(readShared(`#job=${encodeURIComponent(JSON.stringify({ title: "X", url: "javascript:alert(1)" }))}`)!.url, "");
  console.log("PASS the bookmark reads the advert on the page, and what it sends is treated as untrusted");

  const { judgeReading } = await import("../../src/lib/documents/reader");
  const read = judgeReading(["Led a team of four rangers", "Planned the burn season", "Never printed"], ["Led a team of   SKILLS", "four rangers", "Planned the burn sea-", "son"], "Led a team of\nfour rangers\nPlanned the burn sea-\nson\nSKILLS");
  assert.deepEqual([read.jumbled, read.missing], [["Led a team of four rangers"], ["Never printed"]]);
  console.log("PASS the reader preview finds sentences that software reading across the page would break");

}
main().then(() => mongoose.disconnect()).then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
