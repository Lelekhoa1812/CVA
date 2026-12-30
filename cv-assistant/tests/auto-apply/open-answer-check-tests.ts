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
import { buildAnswersPrompt } from "../../src/lib/auto-apply/prepare";

const profile = {
  name: "Dang Khoa Le",
  skills: "Python, FastAPI, PostgreSQL",
  experiences: [{ companyName: "Mizco", role: "Software Engineer", timeFrom: "2019", timeTo: "2023", summary: "Built payment APIs in Python on PostgreSQL." }],
};
const cvFacts = buildCandidateSummary(profile);
const jobText = "Senior Backend Engineer at Neara. Python and PostgreSQL experience. AWS certification is a plus.";
const entry = (id: string, answer: string) => ({ id, question: "Describe your payment API experience.", answer });

/** A fake check model: it replies with the given verdict for each numbered answer, as the real check is asked to. */
/** The CV text the check was given, read back from its prompt, so a fake reply can cite it as evidence the way the real check must. */
const cvQuote = (prompt: string) => {
  const match = prompt.match(/CV facts[^\n]*:\n("(?:[^"\\]|\\.)*")/);
  return match ? (JSON.parse(match[1]) as string).replace(/\s+/g, " ").slice(0, 300) : "";
};
const verdicts = (...values: string[]): JsonGenerate => async (prompt) => ({ checks: values.map((verdict, index) => ({ n: index + 1, verdict, evidence: cvQuote(prompt) })) });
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
      const generate: JsonGenerate = async (prompt) => ({ checks: [{ n: 2, verdict: "supported", evidence: cvQuote(prompt) }] });
      assert.deepEqual(ids(await backedAnswerIds(entries, { cvFacts, jobText, generate })), ["a2"]);
    },
  },
  {
    name: "with no CV facts nothing is used, and the model is not asked",
    run: async () => {
      let asked = false;
      const kept = await backedAnswerIds([entry("a1", "I built payment APIs in Python.")], { cvFacts: "  ", jobText, generate: async () => { asked = true; return { checks: [{ n: 1, verdict: "supported", evidence: cvQuote(prompt) }] }; } });
      assert.deepEqual(ids(kept), []);
      assert.equal(asked, false);
    },
  },
  {
    name: "openAnswers: a drafted answer with an invented figure is not written, even when the check says supported",
    run: async () => {
      const generate: JsonGenerate = async (prompt) => {
        if (prompt.startsWith("You check answers")) return { checks: [{ n: 1, verdict: "supported", evidence: cvQuote(prompt) }] };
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
        if (prompt.startsWith("You check answers")) return { checks: [{ n: 1, verdict: "supported", evidence: cvQuote(prompt) }] };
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
  // ---- Strict guards for answers sent unread (hallucination review) ----
  {
    name: "the drafting prompt never asks for a guess: factual and choice questions are left empty when the evidence does not show them",
    run: async () => {
      const prompt = buildAnswersPrompt({
        candidate: cvFacts, preferences: { ...EMPTY_PREFERENCES }, job: { title: "Senior Backend Engineer", company: "Neara", location: "Melbourne", url: "", applyUrl: "", descriptionText: jobText },
        description: jobText, questions: [{ id: "q1", fieldName: "x", label: "Which cloud warehouse?", type: "select", required: true, category: "other", options: [{ label: "Snowflake", value: "Snowflake" }] } as never],
      });
      assert.doesNotMatch(prompt, /even when unsure|Be autonomous|best supported answer to every question|Pick the option the evidence supports best/);
      assert.match(prompt, /factual[^\n]*choice[^\n]*empty string[^\n]*evidence/i);
    },
  },
  {
    name: "a named tool that only the job posting mentions is dropped, even when the model says supported",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I have used Apache Kafka in production.")], { cvFacts, jobText: "Kafka and Spark are needed.", generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "a drug or procedure the CV does not name is dropped",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I have administered adrenaline and intubated patients during resuscitation.")], { cvFacts, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "a near-miss certificate (ALS on the CV, ACLS asked and claimed) is dropped",
    run: async () => {
      const cvAls = buildCandidateSummary({ ...profile, skills: "Python, ALS" });
      const kept = await backedAnswerIds([{ id: "a1", question: "Do you hold a current ACLS certificate?", answer: "Yes" }], { cvFacts: cvAls, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "a scope verb the CV does not back is dropped: 'coordinated a team of 3' does not support 'oversaw staff'",
    run: async () => {
      const cvTeam = buildCandidateSummary({ ...profile, experiences: [{ companyName: "Mizco", role: "Engineer", timeFrom: "2019", timeTo: "2023", summary: "Coordinated a team of 3 engineers on payment APIs." }] });
      const kept = await backedAnswerIds([entry("a1", "I oversaw staff performance at Mizco.")], { cvFacts: cvTeam, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "an improvement technique the CV never mentions is dropped",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I used lean and six sigma methods to improve the payment APIs.")], { cvFacts, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "a count written as a number word is checked against the CV digit: 'three' is backed by '3', 'four' is not",
    run: async () => {
      const cvTeam = buildCandidateSummary({ ...profile, experiences: [{ companyName: "Mizco", role: "Engineer", timeFrom: "2019", timeTo: "2023", summary: "Coordinated a team of 3 engineers on payment APIs." }] });
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "I coordinated a team of three engineers at Mizco.")], { cvFacts: cvTeam, jobText: "", generate: verdicts("supported") })), ["a1"]);
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "I coordinated a team of four engineers at Mizco.")], { cvFacts: cvTeam, jobText: "", generate: verdicts("supported") })), []);
    },
  },
  {
    name: "a single-digit year count the CV does not contain is dropped (for example '4 years' or '0 years')",
    run: async () => {
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "4")], { cvFacts, jobText: "", generate: verdicts("supported") })), []);
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "I have 4 years of Python experience.")], { cvFacts, jobText: "", generate: verdicts("supported") })), []);
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "0 years")], { cvFacts, jobText: "", generate: verdicts("supported") })), []);
    },
  },
  {
    name: "job advert text is not evidence: a figure and a tool that appear only in the posting are dropped",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I have 5 years of Kafka experience.")], { cvFacts, jobText: "5+ years of Kafka experience required.", generate: verdicts("supported") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "a Yes to a have-you question is used only when the thing it names is on the CV (Kafka absent is dropped, Python present is kept)",
    run: async () => {
      const absent = await backedAnswerIds([{ id: "a1", question: "Have you used Apache Kafka in production?", answer: "Yes" }], { cvFacts, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(absent), []);
      const present = await backedAnswerIds([{ id: "a1", question: "Have you used Python in production?", answer: "Yes" }], { cvFacts, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(present), ["a1"]);
    },
  },
  {
    name: "a No is never asserted from silence: 'No' to Kafka or to management is left for the applicant",
    run: async () => {
      const kafka = await backedAnswerIds([{ id: "a1", question: "Have you used Kafka in production?", answer: "No" }], { cvFacts, jobText: "", generate: verdicts("supported") });
      const managed = await backedAnswerIds([{ id: "a2", question: "Have you managed other people at work?", answer: "No" }], { cvFacts, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(kafka), []);
      assert.deepEqual(ids(managed), []);
    },
  },
  {
    name: "a choice answer must be on the CV: 'Snowflake' is kept when the CV has it, 'Redshift' is dropped",
    run: async () => {
      const cvSnow = buildCandidateSummary({ ...profile, skills: "Python, Snowflake" });
      const q = "Which cloud data warehouse have you worked with?";
      assert.deepEqual(ids(await backedAnswerIds([{ id: "a1", question: q, answer: "Snowflake" }], { cvFacts: cvSnow, jobText: "", generate: verdicts("supported") })), ["a1"]);
      assert.deepEqual(ids(await backedAnswerIds([{ id: "a1", question: q, answer: "Redshift" }], { cvFacts: cvSnow, jobText: "", generate: verdicts("supported") })), []);
    },
  },
  {
    name: "no_claim is not accepted for a sentence that says what the person did, however the model labels it",
    run: async () => {
      const kept = await backedAnswerIds([entry("a1", "I built payment APIs in Python on PostgreSQL at Mizco.")], { cvFacts, jobText, generate: verdicts("no_claim") });
      assert.deepEqual(ids(kept), []);
    },
  },
  {
    name: "more than the batch size is split into batches and every answer is checked, not skipped",
    run: async () => {
      const entries = Array.from({ length: 20 }, (_, index) => entry(`a${index + 1}`, "I built payment APIs in Python on PostgreSQL at Mizco."));
      let calls = 0;
      const generate: JsonGenerate = async (prompt) => {
        calls += 1;
        const count = (prompt.match(/\[\d+\] Question:/g) || []).length;
        return { checks: Array.from({ length: count }, (_, index) => ({ n: index + 1, verdict: "supported", evidence: cvQuote(prompt) })) };
      };
      const kept = await backedAnswerIds(entries, { cvFacts, jobText, generate });
      assert.equal(kept.size, 20);
      assert.ok(calls >= 2, `expected more than one check call, got ${calls}`);
    },
  },
  {
    name: "a failed batch drops only its own answers",
    run: async () => {
      const entries = Array.from({ length: 20 }, (_, index) => entry(`a${index + 1}`, "I built payment APIs in Python on PostgreSQL at Mizco."));
      let calls = 0;
      const generate: JsonGenerate = async (prompt) => {
        calls += 1;
        if (calls === 2) throw new Error("provider timeout");
        const count = (prompt.match(/\[\d+\] Question:/g) || []).length;
        return { checks: Array.from({ length: count }, (_, index) => ({ n: index + 1, verdict: "supported", evidence: cvQuote(prompt) })) };
      };
      const kept = await backedAnswerIds(entries, { cvFacts, jobText, generate });
      assert.equal(kept.size, 14);
      assert.ok(entries.slice(0, 14).every((item) => kept.has(item.id)));
    },
  },
  {
    name: "the question's own scope word must be backed by the CV: 'supervised' is not shown by 'coordinated a team of 3'",
    run: async () => {
      const cvTeam = buildCandidateSummary({ ...profile, experiences: [{ companyName: "Mizco", role: "Engineer", timeFrom: "2019", timeTo: "2023", summary: "Coordinated a team of 3 engineers on payment APIs." }] });
      const supervised = await backedAnswerIds([{ id: "a1", question: "How many staff have you supervised?", answer: "3" }], { cvFacts: cvTeam, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(supervised), []);
      const coordinated = await backedAnswerIds([{ id: "a1", question: "How many staff have you coordinated?", answer: "3" }], { cvFacts: cvTeam, jobText: "", generate: verdicts("supported") });
      assert.deepEqual(ids(coordinated), ["a1"]);
    },
  },
  {
    name: "a years answer must sit beside the thing it counts: '3+ years' of TypeScript is not shown by 'three client web apps'",
    run: async () => {
      const cvTs = buildCandidateSummary({ ...profile, skills: "TypeScript, React", experiences: [{ companyName: "Bluewave", role: "Frontend Engineer", timeFrom: "2020", timeTo: "Present", summary: "Built the React and TypeScript design system used across three client web apps." }] });
      const q = "How many years have you worked with TypeScript?";
      assert.deepEqual(ids(await backedAnswerIds([{ id: "a1", question: q, answer: "3+ years" }], { cvFacts: cvTs, jobText: "", generate: verdicts("supported") })), []);
      const cvYears = buildCandidateSummary({ ...profile, skills: "TypeScript, React", experiences: [{ companyName: "Bluewave", role: "Frontend Engineer", timeFrom: "2020", timeTo: "Present", summary: "Used TypeScript for 3 years on the design system." }] });
      assert.deepEqual(ids(await backedAnswerIds([{ id: "a1", question: q, answer: "3" }], { cvFacts: cvYears, jobText: "", generate: verdicts("supported") })), ["a1"]);
    },
  },
  {
    name: "a Yes is used only when the activity it names is on the CV, not just the tool: 'built dashboards in Power BI' needs dashboards",
    run: async () => {
      const cvSkill = buildCandidateSummary({ ...profile, skills: "Excel, Power BI" });
      const q = "Have you built dashboards in Power BI?";
      assert.deepEqual(ids(await backedAnswerIds([{ id: "a1", question: q, answer: "Yes" }], { cvFacts: cvSkill, jobText: "", generate: verdicts("supported") })), []);
      const cvDash = buildCandidateSummary({ ...profile, skills: "Excel, Power BI", experiences: [{ companyName: "Mizco", role: "Analyst", timeFrom: "2019", timeTo: "2023", summary: "Built dashboards in Power BI for dispatch reporting." }] });
      assert.deepEqual(ids(await backedAnswerIds([{ id: "a1", question: q, answer: "Yes" }], { cvFacts: cvDash, jobText: "", generate: verdicts("supported") })), ["a1"]);
    },
  },
  {
    name: "a supported verdict without the CV sentence that backs it is dropped",
    run: async () => {
      const generate: JsonGenerate = async () => ({ checks: [{ n: 1, verdict: "supported", evidence: "" }] });
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "I built payment APIs in Python on PostgreSQL.")], { cvFacts, jobText, generate })), []);
    },
  },
  {
    name: "a supported verdict whose quoted evidence is not on the CV is dropped",
    run: async () => {
      const generate: JsonGenerate = async () => ({ checks: [{ n: 1, verdict: "supported", evidence: "Led a payments platform rewrite across five regions for ten years." }] });
      assert.deepEqual(ids(await backedAnswerIds([entry("a1", "I built payment APIs in Python on PostgreSQL.")], { cvFacts, jobText, generate })), []);
    },
  },
  {
    name: "an open question about a past event is not answered when the CV has none of its distinctive words (invented incident)",
    run: async () => {
      const incident = { id: "a1", question: "Describe a data quality incident you resolved and its business impact.", answer: "I identified a data quality issue in the pipelines and fixed it." };
      assert.deepEqual(ids(await backedAnswerIds([incident], { cvFacts, jobText: "", generate: verdicts("supported") })), []);
    },
  },
  {
    name: "a why-question about motivation is not blocked by the past-event words it mentions",
    run: async () => {
      const why = { id: "a1", question: "Why do you want to join Lumen Health as a data engineer?", answer: "I am drawn to Lumen Health's mission and the chance to work on streaming pipelines." };
      assert.deepEqual(ids(await backedAnswerIds([why], { cvFacts, jobText: "", generate: verdicts("no_claim") })), ["a1"]);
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
