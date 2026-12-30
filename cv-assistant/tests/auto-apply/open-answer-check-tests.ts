/**
 * Model-written form answers are used only when the CV facts back them: code guards, a second model check (fake here, never live) and the Jev veto.
 * Run with: node -r tsconfig-paths/register -r ./scripts/plain-ts.cjs tests/auto-apply/open-answer-check-tests.ts
 */
import { couldSendUnread } from "../../src/lib/auto-apply/questions";
import assert from "node:assert/strict";
import { backedAnswerIds, type JsonGenerate } from "../../src/lib/auto-apply/answer-check";
import { buildCandidateSummary } from "../../src/lib/auto-apply/candidate";
import { answerOpenFields, mayWriteOpenAnswers, savedOpenAnswers } from "../../src/lib/auto-apply/open-answers";
import { EMPTY_PREFERENCES } from "../../src/lib/auto-apply/questions";

const profile = {
  name: "Dang Khoa Le",
  skills: "Python, FastAPI, PostgreSQL",
  experiences: [{ companyName: "Mizco", role: "Software Engineer", timeFrom: "2019", timeTo: "2023", summary: "Built payment APIs in Python on PostgreSQL." }],
};
const cvFacts = buildCandidateSummary(profile);
const jobText = "Senior Backend Engineer at Neara. Python and PostgreSQL experience. AWS certification is a plus.";
const entry = (id: string, answer: string) => ({ id, question: `Question ${id}`, answer });

/** A fake check model: it replies with the given verdict for each numbered answer, as the real check is asked to. */
const verdicts = (...values: string[]): JsonGenerate => async () => ({ checks: values.map((verdict, index) => ({ n: index + 1, verdict })) });
const ids = (set: Set<string>) => [...set].sort();

const tests: Array<{ name: string; run: () => Promise<void> }> = [
  {
    name: "only a draft that could be sent unread is checked, so a weak suggestion stays for the applicant",
    run: async () => {
      const draft = { source: "ai", value: "LinkedIn", confidence: 0.3 } as never;
      assert.equal(couldSendUnread(draft), false);
      assert.equal(couldSendUnread({ source: "ai", value: "LinkedIn", confidence: 0.75 } as never), true);
      assert.equal(couldSendUnread({ source: "profile", value: "LinkedIn", confidence: 1 } as never), false);
    },
  },
  {
    name: "an invented certification is dropped even when the model says supported",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "Yes, I am AWS Certified Solutions Architect.")], { cvFacts, jobText, generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "an invented figure absent from the CV and job text is dropped even when the model says supported",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I have 10 years of Python experience.")], { cvFacts, jobText, generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "an answer the CV backs is kept when the model says supported",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I built payment APIs in Python on PostgreSQL.")], { cvFacts, jobText, generate: verdicts("supported") });
      assert.deepEqual(ids(kept), ["a1"]);
    },
  },
  {
    name: "a claim the model marks not_supported is dropped",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I have led a team of engineers at Mizco.")], { cvFacts, jobText, generate: verdicts("not_supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "a motivation answer with no factual claim is kept (no_claim)",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I would enjoy this work and the team's focus on reliability.")], { cvFacts, jobText, generate: verdicts("no_claim") });
      assert.deepEqual(ids(kept), ["a1"]);
    },
  },
  {
    name: "unsure, a missing verdict, a malformed reply or a thrown error drops the answer",
    run: async () => {
      const entries = [entry("a1", "I built payment APIs in Python on PostgreSQL.")];
      const replies: JsonGenerate[] = [
        verdicts("unsure"),
        async () => ({ checks: [] }),
        async () => "not an object with checks",
        async () => { throw new Error("provider timeout"); },
      ];
      for (const generate of replies) assert.deepEqual(ids(await backedAnswerIds(entries, { cvFacts, jobText, generate })), []);
    },
  },
  {
    name: "one answer the check omits is dropped while the others are judged on their own",
    run: async () => {
      const entries = [entry("a1", "I built payment APIs in Python on PostgreSQL."), entry("a2", "I have used FastAPI at Mizco.")];
      const generate: JsonGenerate = async () => ({ checks: [{ n: 2, verdict: "supported" }] });
      assert.deepEqual(ids(await backedAnswerIds(entries, { cvFacts, jobText, generate })), ["a2"]);
    },
  },
  {
    name: "with no CV facts nothing is used, and the model is not asked",
    run: async () => {
      let asked = false;
      const kept = await backedAnswerIds([entry("a1", "I built payment APIs in Python.")], { cvFacts: "  ", jobText, generate: async () => { asked = true; return { checks: [{ n: 1, verdict: "supported" }] }; } });
      assert.deepEqual(ids(kept), []);
      assert.equal(asked, false);
    },
  },
  {
    name: "openAnswers: a drafted answer with an invented figure is not written, even when the check says supported",
    run: async () => {
      const generate: JsonGenerate = async (prompt) => {
        if (prompt.startsWith("You check answers")) return { checks: [{ n: 1, verdict: "supported" }] };
        return { answers: [{ id: "q1", value: "I have 10 years of experience building payment APIs in Python.", confidence: 0.95 }] };
      };
      const answers = await answerOpenFields({
        fields: [{ label: "Describe your experience building payment APIs", type: "textarea", options: [] }],
        profile, preferences: { ...EMPTY_PREFERENCES }, memory: [], job: { title: "Senior Backend Engineer", company: "Neara", location: "Melbourne", url: "", applyUrl: "", descriptionText: jobText },
        mayWrite: true, generate,
      });
      assert.deepEqual(answers.filter((answer) => answer.source === "written"), []);
    },
  },
  {
    name: "openAnswers: a drafted answer the CV backs is written",
    run: async () => {
      const generate: JsonGenerate = async (prompt) => {
        if (prompt.startsWith("You check answers")) return { checks: [{ n: 1, verdict: "supported" }] };
        return { answers: [{ id: "q1", value: "I built payment APIs in Python on PostgreSQL at Mizco.", confidence: 0.95 }] };
      };
      const answers = await answerOpenFields({
        fields: [{ label: "Describe your experience building payment APIs", type: "textarea", options: [] }],
        profile, preferences: { ...EMPTY_PREFERENCES }, memory: [], job: { title: "Senior Backend Engineer", company: "Neara", location: "Melbourne", url: "", applyUrl: "", descriptionText: jobText },
        mayWrite: true, generate,
      });
      assert.deepEqual(answers.filter((answer) => answer.source === "written").map((answer) => answer.value), ["I built payment APIs in Python on PostgreSQL at Mizco."]);
    },
  },
  {
    name: "written answers are allowed in submit mode whatever the hands-off setting, and never in check mode",
    run: async () => {
      assert.equal(mayWriteOpenAnswers("submit"), true);
      assert.equal(mayWriteOpenAnswers("check"), false);
    },
  },
  {
    name: "pre-picked answers come only from the applicant's own saved answers, never from a written draft",
    run: async () => {
      const job = { title: "Senior Backend Engineer", company: "Neara", location: "Melbourne", url: "", applyUrl: "", descriptionText: jobText };
      const memory = [{ questionPattern: "Will you now or in the future require sponsorship?", answer: "No" }];
      const saved = await savedOpenAnswers({ fields: [{ label: "Will you now or in the future require sponsorship?", type: "select", options: ["Yes", "No"] }], profile, preferences: { ...EMPTY_PREFERENCES }, memory, job });
      assert.deepEqual(saved.map((answer) => [answer.value, answer.source]), [["No", "saved"]]);
      const none = await savedOpenAnswers({ fields: [{ label: "Describe a project you are proud of", type: "textarea", options: [] }], profile, preferences: { ...EMPTY_PREFERENCES }, memory: [], job });
      assert.deepEqual(none, []);
    },
  },
];

async function main() {
  let failed = 0;
  for (const test of tests) {
    try {
      await test.run();
      console.log(`PASS ${test.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${test.name}`);
      console.error(error);
    }
  }
  if (failed) {
    console.error(`${failed} of ${tests.length} tests failed.`);
    process.exit(1);
  }
  console.log(`${tests.length} open-answer check tests passed.`);
}

void main();
