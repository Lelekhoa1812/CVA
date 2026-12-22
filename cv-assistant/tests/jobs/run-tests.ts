/** Tracker, account and session routes against a disposable MongoDB on this machine (TEST_MONGO_URI). No model is called. Run with `npm run test:jobs`. */
import { readMoney } from "../../src/lib/money";
import assert from "node:assert/strict";
import fs from "node:fs";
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
  const { trackApplied } = await import("../../src/lib/jobs/tracker");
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

  assert.equal((await call(account.DELETE, a, { password: "second-password", confirm: "someone" })).status, 400);
  assert.equal((await call(account.DELETE, a, { password: "first-password", confirm: a.username })).status, 403);
  assert.equal((await call(account.DELETE, a, { password: "second-password", confirm: a.username })).status, 200);
  for (const model of userOwnedModels()) assert.equal(await model.countDocuments({ userId: a.id }), 0, model.modelName);
  assert.equal(await UserModel.countDocuments({ _id: a.id }), 0);
  assert.equal(await AutoApplyMemoryModel.countDocuments({ userId: b.id }), 1);
  assert.equal((await call(jobs.GET, a)).status, 401);
  console.log("PASS deleting an account removes everything it owns and nothing else");

  const registry = fs.readFileSync(path.join(root, "src/lib/models/registry.ts"), "utf8");
  for (const name of fs.readdirSync(path.join(root, "src/lib/models"))) if (name !== "registry.ts") assert.ok(registry.includes(`"./${name.replace(/\.ts$/, "")}"`), `${name} is missing from registry.ts, so account export and deletion would skip it`);
  for (const route of walk(path.join(root, "src/app/api")).filter((name) => name.endsWith("route.ts") && !name.includes("/api/auth/") && !name.includes("[...path]"))) {
    const source = fs.readFileSync(route, "utf8");
    assert.ok(!/getAuthFromCookies/.test(source) && /getSession|requireAutoApplyAuth|withSession/.test(source), `${route} must check the session, not only the token`);
  }
  console.log("PASS every model is covered by export and deletion, and every route checks the live session");

  const keywords = [{ term: "React", must: true, aliases: ["ReactJS"] }, { term: "Go", must: true, aliases: [] }, { term: "Terraform", must: false, aliases: [] }];
  const report = buildAtsReport({ keywords, basis: "ai", resumeText: "Built ReactJS apps for Google", profileText: "Built ReactJS apps for Google. Terraform modules." });
  assert.deepEqual([report.score, report.mustScore, report.matched.map((k) => k.term), report.addable.map((k) => k.term), report.gaps.map((k) => k.term)], [33, 50, ["React"], ["Terraform"], ["Go"]]);
  const [question] = groundQuestions([{ question: "Q", why: "", kind: "role", sourceIds: ["E1", "E9"], situation: "Led 4 people", task: "", action: "Cut costs", result: "Saved 30%", gap: "" }], new Map([["E1", "Led a team of 4 people and cut costs"]]));
  assert.deepEqual([question.sourceIds, question.situation, question.action, question.result], [["E1"], "Led 4 people", "Cut costs", ""]);
  assert.deepEqual(["160,000 AUD", "$160k", "", "about 160"].map(readMoney), [160_000, 160_000, 0, Number.NaN]);
  console.log("PASS the keyword report never matches inside a word, and interview notes drop figures the CV does not hold");
}
main().then(() => mongoose.disconnect()).then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
