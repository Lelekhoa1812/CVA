/** "What is working" counts. Needs TEST_MONGO_URI. Run with node -r tsconfig-paths/register -r sucrase/register/ts */
import assert from "node:assert/strict";
import { Types } from "mongoose";
import type { Outcomes } from "../../src/lib/jobs/outcome-text";
import { interviewText, replyText, TOO_FEW } from "../../src/lib/jobs/outcome-text";
import { runAll, setup } from "./harness";

async function main() {
  const t = await setup("b_outcomes_tests");
  const route = await import("../../src/app/api/jobs/outcomes/route");
  const { JobLeadModel } = await import("../../src/lib/models/JobLead");
  const { AutoApplyJobCandidateModel } = await import("../../src/lib/models/AutoApplyJobCandidate");
  const { AutoApplyApplicationDraftModel } = await import("../../src/lib/models/AutoApplyApplicationDraft");
  const [ann, bob, cat] = [await t.person("ann"), await t.person("bob"), await t.person("cat")];
  let n = 0;
  const lead = (who: { id: string }, stage: string, extra: { history?: string[]; resume?: object; appliedAt?: Date | null; [key: string]: unknown } = {}) => {
    const { history = [], resume, appliedAt = new Date("2026-12-01T00:00:00Z"), ...rest } = extra;
    n += 1;
    return JobLeadModel.create({ userId: who.id, title: `Role ${n}`, company: `Company ${n}`, dedupeKey: `k${n}`, source: "seek", listingUrl: `https://www.seek.com.au/job/${n}`, ...rest, track: { stage, appliedAt, resume, history: [...history, stage].map((item) => ({ stage: item, at: new Date() })) } });
  };
  const load = async (who: typeof ann) => (await t.call(route.GET, who)).json as Outcomes;
  const row = (rows: Outcomes["boards"], label: string) => rows.find((item) => item.label === label);

  await runAll([
    ["nobody signed in gets nothing, and a new account counts to zero", async () => {
      assert.equal((await t.call(route.GET, null)).status, 401);
      await lead(cat, "saved", { appliedAt: null });
      await lead(cat, "withdrawn", { appliedAt: null });
      assert.deepEqual(await load(cat), { total: { applications: 0, replies: 0, interviews: 0 }, boards: [], resumes: [], unknownResume: 0 });
    }],
    ["replies and interviews are counted by board and by resume", async () => {
      const resume = { name: "One page", hash: "aaa111aaa" };
      for (let i = 0; i < 7; i += 1) await lead(ann, "applied", { resume });
      await lead(ann, "rejected", { resume }); // a reply, no interview
      await lead(ann, "rejected", { resume, history: ["applied", "interview"] }); // an interview, then no
      await lead(ann, "offer", { resume, source: "linkedin" });
      await lead(ann, "withdrawn", { resume, source: "linkedin" }); // sent, then pulled out: no reply
      await lead(ann, "saved", { appliedAt: null }); // never sent
      await lead(ann, "applied", { resume, history: ["interview"] }); // picked Interview by mistake and put it back
      await lead(bob, "offer", { resume });
      const result = await load(ann);
      assert.deepEqual(result.total, { applications: 12, replies: 3, interviews: 2 });
      assert.deepEqual(row(result.boards, "SEEK") || row(result.boards, "Seek"), { label: result.boards[0].label, detail: "", applications: 10, replies: 2, interviews: 1, tooFew: false });
      assert.deepEqual(row(result.boards, "LinkedIn"), { label: "LinkedIn", detail: "", applications: 2, replies: 1, interviews: 1, tooFew: true });
      assert.deepEqual(result.resumes, [{ label: "One page", detail: "", applications: 12, replies: 3, interviews: 2, tooFew: false }]);
      assert.equal((await load(bob)).total.applications, 1);
    }],
    ["nine are too few to judge and ten are enough", async () => {
      const dan = await t.person("dan");
      for (let i = 0; i < 9; i += 1) await lead(dan, i < 2 ? "rejected" : "applied");
      const nine = (await load(dan)).boards[0];
      assert.equal(nine.tooFew, true);
      assert.equal(replyText(nine), "2 of 9 got a reply");
      assert.equal(interviewText(nine), "0 of 9 got an interview");
      assert.match(TOO_FEW, /Too few to judge.*10/);
      await lead(dan, "applied");
      assert.equal((await load(dan)).boards[0].tooFew, false);
    }],
    ["older applications find their resume through Auto Apply, only the person's own, and versions stay apart", async () => {
      const eve = await t.person("eve");
      const sent = async (owner: string, job: { dedupeKey: string; listingUrl?: string | null }, link: object, resumeHash: string, status = "applied") => {
        const candidate = await AutoApplyJobCandidateModel.create({ userId: owner, sessionId: new Types.ObjectId(), title: "x", dedupeKey: `c${n += 1}`, status, ...link });
        await AutoApplyApplicationDraftModel.create({ userId: owner, sessionId: candidate.sessionId, jobCandidateId: candidate._id, resumeName: "Mine", resumeHash });
        return job;
      };
      const [one, two, three, four] = [await lead(eve, "applied"), await lead(eve, "interview"), await lead(eve, "applied"), await lead(eve, "applied")];
      await sent(eve.id, one, { leadId: one._id }, "v1v1v1v1");
      await sent(eve.id, two, { url: two.listingUrl }, "v2v2v2v2");
      await sent(bob.id, three, { leadId: three._id, dedupeKey: three.dedupeKey }, "bobs"); // another person's
      await sent(eve.id, four, { leadId: four._id }, "draft", "prepared"); // written, never sent
      const result = await load(eve);
      assert.equal(result.unknownResume, 2);
      assert.deepEqual(result.resumes.map((item) => [item.label, item.applications, item.interviews]).sort(), [["Mine", 1, 0], ["Mine", 1, 1]]);
      assert.equal(new Set(result.resumes.map((item) => item.detail)).size, 2);
      assert.match(result.resumes[0].detail, /^Version first sent 1 Dec 2026, v/);
    }],
    ["a saved job given an interview date is not counted as applied for", async () => {
      const gus = await t.person("gus");
      await lead(gus, "interview", { appliedAt: null }); // Saved, then an interview date typed in: the stage moves, but nothing was sent
      await lead(gus, "offer", { appliedAt: null });
      await lead(gus, "rejected", { appliedAt: null });
      assert.deepEqual(await load(gus), { total: { applications: 0, replies: 0, interviews: 0 }, boards: [], resumes: [], unknownResume: 0 });
    }],
    ["a job moved to interview before it was applied for, but sent through Auto Apply, is counted", async () => {
      const hal = await t.person("hal");
      const job = await lead(hal, "interview", { appliedAt: null }); // stage set directly, then the application was sent through Auto Apply
      await AutoApplyJobCandidateModel.create({ userId: hal.id, sessionId: new Types.ObjectId(), leadId: job._id, title: "x", dedupeKey: `c${n += 1}`, status: "applied" });
      assert.deepEqual((await load(hal)).total, { applications: 1, replies: 1, interviews: 1 });
    }],
    ["a job added by hand is put under the board its link points to", async () => {
      const fay = await t.person("fay");
      await lead(fay, "applied", { source: "manual", listingUrl: "https://au.linkedin.com/jobs/view/1" });
      await lead(fay, "applied", { source: "auto_apply", listingUrl: "", applicationUrl: "https://careers.acme.example/1" });
      await lead(fay, "applied", { source: "manual", listingUrl: "", applicationUrl: "" });
      assert.deepEqual((await load(fay)).boards.map((item) => item.label).sort(), ["Added without a link", "Employer's own site", "LinkedIn"]);
    }],
  ], t.finish);
}
void main();
