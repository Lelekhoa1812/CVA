import assert from "node:assert/strict";
import { plainLetter, withoutRepeats } from "../../src/lib/documents/content";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { inventedFigures } from "../../src/lib/documents/grounding";
import { addressLetter, draftFaults, dropRecital, fillLetter, hollowSentences, proveLetter, proveLines, settleLetter, tooShort } from "../../src/lib/documents/letter";
import type { AgentDeps } from "../../src/lib/documents/agent";
import type { ContentDoc, TextBlock } from "../../src/lib/documents/types";
import { runSuite } from "./harness";

const facts = buildSnapshot({
  name: "Ana Test", skills: ["QGIS", "Excel"], languages: "English, Swedish",
  experiences: [{ companyName: "Creek Trust", role: "Field Officer", timeFrom: "2019", timeTo: "2022", description: "Collected 48 water samples from six sites. Mapped the results in QGIS and wrote the field notes." }],
});
const two = buildSnapshot({
  name: "Ana Test", skills: ["QGIS", "Excel"], languages: "English",
  experiences: [
    { companyName: "Corner Bean Cafe", role: "Barista", timeFrom: "2022", timeTo: "2024", description: "Opened the cafe three mornings a week and balanced the till. Trained two new staff on the coffee machine." },
    { companyName: "Creek Trust", role: "Field Officer", timeFrom: "2019", timeTo: "2022", description: "Collected 48 water samples from six sites. Mapped the results in QGIS and wrote the field notes." },
  ],
});
const JOB = { jobTitle: "Environmental Officer", company: "Harrow Council" };
const ADVERT = { text: "The Environmental Officer works from boats at Unit 3B and must be fluent in Swedish.", job: `${JOB.jobTitle}\n${JOB.company}` };
const letter = (...paragraphs: string[]): ContentDoc => ({ ...verbatimContent("letter", facts), letter: { date: "1 May 2026", recipient: ["Hiring team", JOB.company], greeting: "Dear hiring team,", closing: "Kind regards,", paragraphs: paragraphs.map((text, i) => ({ id: `l${i + 1}`, text, sourceIds: ["e1"], origin: "rewritten" as const })) } });
const body = (content: ContentDoc) => content.letter!.paragraphs.map((item) => item.text).join(" ");
const answering = (sentences: unknown[]): AgentDeps => ({ complete: async () => JSON.stringify({ sentences }), checkClaims: async () => null });

const OPEN = "I am applying for the Environmental Officer role at Harrow Council.";
const TRUE = "At Creek Trust I collected 48 water samples from six sites.";
const FALSE = "I have worked safely outdoors from boats in rough weather.";

const rewritten = (...texts: string[]): ContentDoc => ({ ...verbatimContent("resume", two), experience: [{ factId: "e1", bullets: texts.map((text, i) => ({ id: `e1.${i + 1}`, text, sourceIds: ["e1"], origin: "rewritten" as const })) }], summary: null, projects: [] });
const lines = (...added: string[]): AgentDeps => ({ complete: async () => JSON.stringify({ lines: added.map((item, i) => ({ n: i + 1, added: item })) }), checkClaims: async () => null });

void runSuite("letter", [
  { name: "a resume line that joins two facts into a new claim is flagged, and a reworded one is not", run: async () => {
    const content = rewritten("Balanced the till and trained staff across three entities.", "Trained two new staff to use the coffee machine.");
    const found = await proveLines(lines("across three entities", ""), { content, facts: two });
    assert.deepEqual([found.checked, found.problems.map((item) => item.blockId)], [true, ["e1.1"]]);
  } },
  { name: "malformed resume proof rows retry and then use the conservative fallback", run: async () => {
    const malformed: unknown[][] = [
      [{ n: 1, added: "each morning" }, { n: 2, added: "" }, { n: 1, added: "" }],
      [{ n: 1 }, { n: 2, added: "" }],
      [{ n: 1, added: 42 }, { n: 2, added: "" }],
      [{ n: 1, added: "each morning" }, { n: 3, added: "" }],
      [{ n: 1, added: "each morning" }, { n: 1.5, added: "" }],
      [{ n: true, added: "each morning" }, { n: 2, added: "" }],
    ];
    for (const reply of malformed) {
      const attempts: Array<boolean | undefined> = [];
      const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ again }) => { attempts.push(again); return JSON.stringify({ lines: reply }); } };
      const content = rewritten("Balanced the till each morning.", "Trained two new staff on the coffee machine.");
      const found = await proveLines(deps, { content, facts: two });
      assert.deepEqual(attempts, [false, true], JSON.stringify(reply));
      assert.equal(found.checked, false);
      assert.deepEqual(found.problems.map((item) => item.blockId), ["e1.1"]);
    }
  } },
  { name: "a complete reordered resume proof reply succeeds after an invalid first reply", run: async () => {
    const attempts: Array<boolean | undefined> = [];
    const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ again }) => {
      attempts.push(again);
      return JSON.stringify({ lines: again ? [{ n: "2", added: "" }, { n: 1, added: "each morning" }] : [{ n: 1, added: "" }, { n: 1, added: "" }] });
    } };
    const found = await proveLines(deps, { content: rewritten("Balanced the till each morning.", "Trained two new staff on the coffee machine."), facts: two });
    assert.deepEqual(attempts, [false, true]);
    assert.equal(found.checked, true);
    assert.deepEqual(found.problems.map((item) => item.blockId), ["e1.1"]);
  } },
  { name: "a malformed resume proof batch falls back without discarding a complete batch", run: async () => {
    const content = rewritten(...Array.from({ length: 13 }, (_, i) => `Handled case ${i + 2}.`));
    const attempts: Array<{ first: boolean; again: boolean | undefined }> = [];
    const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ prompt, again }) => {
      const first = prompt.includes("Handled case 2.");
      attempts.push({ first, again });
      return JSON.stringify({ lines: first ? [{ n: 1, added: "" }, { n: 1, added: "" }] : [{ n: 1, added: "" }] });
    } };
    const found = await proveLines(deps, { content, facts: two });
    assert.equal(found.checked, false);
    assert.deepEqual(attempts.filter((item) => item.first).map((item) => item.again), [false, true]);
    assert.deepEqual(attempts.filter((item) => !item.first).map((item) => item.again), [false]);
    assert.deepEqual(found.problems.map((item) => item.blockId), content.experience[0].bullets.slice(0, 12).map((item) => item.id));
  } },
  { name: "a doubted fragment is not cleared just because it appears within a longer fact", run: async () => {
    const found = await proveLines(lines("balanced the till"), { content: rewritten("Balanced the till each morning."), facts: two });
    assert.deepEqual(found.problems.map((item) => item.blockId), ["e1.1"]);
    const copied = await proveLines(lines("trained two new staff"), { content: rewritten("Trained two new staff on the coffee machine."), facts: two });
    assert.deepEqual(copied.problems, []);
  } },
  { name: "with no model, a resume line stays only when a complete source sentence matches", run: async () => {
    const down: AgentDeps = { complete: async () => { throw new Error("timed out"); }, checkClaims: async () => null };
    const found = await proveLines(down, { content: rewritten("Trained two new staff on the coffee machine.", "Managed supplier contracts and weekly rostering."), facts: two });
    assert.deepEqual([found.checked, found.problems.map((item) => item.blockId)], [false, ["e1.2"]]);
  } },
  { name: "a phrase in a negated source does not cancel the proof warning", run: async () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Not certified in nursing." }] });
    const content: ContentDoc = { ...verbatimContent("resume", own), experience: [{ factId: "e1", bullets: [{ id: "e1.1", text: "Certified in nursing.", sourceIds: ["e1"], origin: "rewritten" }] }] };
    const found = await proveLines(lines("certified"), { content, facts: own });
    assert.deepEqual(found.problems.map((item) => item.blockId), ["e1.1"]);
  } },
  { name: "a failed proof does not trust a near-copy that changes frequency", run: async () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Prepared reports for customers every month." }] });
    const content: ContentDoc = { ...verbatimContent("resume", own), experience: [{ factId: "e1", bullets: [{ id: "e1.1", text: "Prepared reports for customers every week.", sourceIds: ["e1"], origin: "rewritten" }] }] };
    const down: AgentDeps = { complete: async () => { throw new Error("offline"); }, checkClaims: async () => null };
    const found = await proveLines(down, { content, facts: own });
    assert.equal(found.checked, false);
    assert.deepEqual(found.problems.map((item) => item.blockId), ["e1.1"]);
  } },
  { name: "a failed proof preserves exact non-English wording but not a changed sentence", run: async () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "資料を作成しました。" }] });
    const content: ContentDoc = { ...verbatimContent("resume", own), experience: [{ factId: "e1", bullets: [{ id: "e1.1", text: "資料を作成しました。", sourceIds: ["e1"], origin: "rewritten" }, { id: "e1.2", text: "資料を効率的に作成しました。", sourceIds: ["e1"], origin: "rewritten" }] }] };
    const down: AgentDeps = { complete: async () => { throw new Error("offline"); }, checkClaims: async () => null };
    const found = await proveLines(down, { content, facts: own });
    assert.deepEqual(found.problems.map((item) => item.blockId), ["e1.2"]);
  } },
  { name: "moving old wording to another source still requires proof", run: async () => {
    const old = rewritten("Trained two new staff on the coffee machine.");
    const moved: ContentDoc = { ...old, experience: [{ factId: "e2", bullets: [{ id: "e2.1", text: old.experience[0].bullets[0].text, sourceIds: ["e2"], origin: "rewritten" }] }] };
    const found = await proveLines(lines("Trained two new staff"), { content: moved, facts: two, previous: old });
    assert.deepEqual(found.problems.map((item) => item.blockId), ["e2.1"]);
    const recited: ContentDoc = { ...old, experience: [{ factId: "e1", bullets: [{ ...old.experience[0].bullets[0], sourceIds: ["e2"] }] }] };
    const changedSource = await proveLines(lines("Trained two new staff"), { content: recited, facts: two, previous: old });
    assert.deepEqual(changedSource.problems.map((item) => item.blockId), ["e1.1"]);
    const unchanged = await proveLines(lines("Trained two new staff"), { content: old, facts: two, previous: old });
    assert.deepEqual(unchanged.problems, []);
  } },
  { name: "when no model can check a letter, what the profile does not nearly spell out is not sent", run: async () => {
    let asked = 0, told = 0;
    const down: AgentDeps = { complete: async () => { asked += 1; throw new Error("timed out"); }, checkClaims: async () => null };
    const content = letter(OPEN, `${TRUE} ${FALSE} It involved long days on the water.`);
    const verdicts = await proveLetter(down, { content, facts, advert: ADVERT, onUnchecked: () => { told += 1; } });
    assert.deepEqual([asked, told], [2, 1]);
    assert.deepEqual(verdicts.map((item) => item.sentence), [FALSE, "It involved long days on the water."]);
    assert.equal(body(settleLetter(content, verdicts, facts, ADVERT, JOB).content), `${OPEN} ${TRUE}`);
  } },
  { name: "a check that failed once is asked again of another model", run: async () => {
    const asked: Array<boolean | undefined> = [];
    const flaky: AgentDeps = { complete: async ({ again }) => { asked.push(again); if (!again) throw new Error("timed out"); return JSON.stringify({ sentences: [{ n: 1, verdict: "no claim" }] }); }, checkClaims: async () => null };
    assert.deepEqual(await proveLetter(flaky, { content: letter(OPEN), facts, advert: ADVERT, onUnchecked: () => assert.fail("it was checked") }), []);
    assert.deepEqual(asked, [false, true]);
  } },
  { name: "fatal proof errors are not retried or treated as unchecked wording", run: async () => {
    const lost = new Error("worker lease lost");
    let calls = 0;
    const deps: AgentDeps = { checkClaims: async () => null, complete: async () => { calls += 1; throw lost; } };
    await assert.rejects(proveLetter(deps, { content: letter(TRUE), facts, advert: ADVERT, isFatal: (error) => error === lost, onUnchecked: () => assert.fail("a lost lease cannot fall back") }), (error) => error === lost);
    assert.equal(calls, 1);
    calls = 0;
    await assert.rejects(proveLines(deps, { content: rewritten("Trained staff on the coffee machine."), facts: two, isFatal: (error) => error === lost }), (error) => error === lost);
    assert.equal(calls, 1);
  } },
  { name: "incomplete or invalid proof replies retry and then use the conservative fallback", run: async () => {
    const malformed: unknown[][] = [
      [{ n: 1, verdict: "no claim" }],
      [{ n: 1, verdict: "no claim" }, { n: 1, verdict: "no claim" }],
      [{ n: 1, verdict: "no claim" }, { n: 3, verdict: "no claim" }],
      [{ n: 1, verdict: "no claim" }, { n: 1.5, verdict: "no claim" }],
      [{ n: true, verdict: "no claim" }, { n: 2, verdict: "no claim" }],
      [{ n: 1, verdict: "no claim" }, { n: 2, verdict: "unknown" }],
      [{ n: 1, verdict: "no claim" }, { n: 2 }],
      [{ n: 1, verdict: "no claim" }, { n: 2, verdict: "proved", proof: "Collected water samples" }],
      [{ n: 1, verdict: "no claim" }, { n: 2, verdict: "proved", claims: "worked from boats" }],
      [{ n: 1, verdict: "no claim" }, { n: 2, verdict: "none" }],
      [{ n: 1, verdict: "no claim" }, { n: 2, verdict: "no claim", claims: "worked from boats" }],
    ];
    for (const sentences of malformed) {
      const attempts: Array<boolean | undefined> = [];
      let unchecked = 0;
      const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ again }) => { attempts.push(again); return JSON.stringify({ sentences }); } };
      const content = letter(TRUE, FALSE);
      const verdicts = await proveLetter(deps, { content, facts, advert: ADVERT, onUnchecked: () => { unchecked += 1; } });
      assert.deepEqual(attempts, [false, true], JSON.stringify(sentences));
      assert.equal(unchecked, 1);
      assert.deepEqual(verdicts.map((item) => item.sentence), [FALSE]);
      assert.doesNotMatch(body(settleLetter(content, verdicts, facts, ADVERT, JOB).content), /rough weather/i);
    }
  } },
  { name: "a complete reordered proof reply after a malformed reply is accepted", run: async () => {
    const attempts: Array<boolean | undefined> = [];
    const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ again }) => {
      attempts.push(again);
      return JSON.stringify({ sentences: again ? [{ n: "2", claims: "x", verdict: " NONE ", unproved: "worked safely outdoors from boats in rough weather" }, { n: 1, claims: "x", verdict: "proved", proof: "Collected 48 water samples from six sites" }] : [{ n: 1, verdict: "no claim" }] });
    } };
    const verdicts = await proveLetter(deps, { content: letter(TRUE, FALSE), facts, advert: ADVERT, onUnchecked: () => assert.fail("retry supplied complete proof") });
    assert.deepEqual(attempts, [false, true]);
    assert.deepEqual(verdicts.map((item) => item.sentence), [FALSE]);
  } },
  { name: "a sentence that leans on one taken out goes with it", run: () => {
    const content = letter(`${OPEN} ${FALSE} It involved long days on the water. ${TRUE}`);
    const settled = settleLetter(content, [{ sentence: FALSE, problem: "", better: "" }], facts, ADVERT, JOB);
    assert.equal(body(settled.content), `${OPEN} ${TRUE}`);
    assert.equal(settled.removed, 2);
  } },
  { name: "a sentence nothing in the profile proves is taken out, and a true one stays", run: async () => {
    const content = letter(OPEN, `${TRUE} ${FALSE}`);
    const verdicts = await proveLetter(answering([{ n: 1, verdict: "no claim" }, { n: 2, claims: "x", verdict: "proved", proof: "Collected 48 water samples from six sites" }, { n: 3, claims: "x", verdict: "none", unproved: "worked safely outdoors from boats in rough weather" }]), { content, facts, advert: ADVERT });
    assert.deepEqual(verdicts.map((item) => item.sentence), [FALSE]);
    const settled = settleLetter(content, verdicts, facts, ADVERT, JOB);
    assert.equal(settled.removed, 1);
    assert.equal(body(settled.content), `${OPEN} ${TRUE}`);
  } },
  { name: "a model that doubts a true sentence does not get it removed", run: async () => {
    const verdicts = await proveLetter(answering([{ n: 1, claims: "x", verdict: "part", unproved: "collected 48 water samples", better: "" }]), { content: letter(TRUE), facts, advert: ADVERT });
    assert.deepEqual(verdicts, []);
  } },
  { name: "an honest gap is never taken out", run: async () => {
    const verdicts = await proveLetter(answering([{ n: 1, claims: "x", verdict: "none", unproved: "have not worked from boats" }]), { content: letter("I have not worked from boats before."), facts, advert: ADVERT });
    assert.deepEqual(verdicts, []);
  } },
  { name: "a made-up proof does not count", run: async () => {
    const verdicts = await proveLetter(answering([{ n: 1, claims: "x", verdict: "proved", proof: "Steered patrol vessels offshore for years" }]), { content: letter(FALSE), facts, advert: ADVERT });
    assert.equal(verdicts.length, 1);
  } },
  { name: "a better sentence replaces the bad one only when it holds up itself", run: () => {
    const settle = (better: string) => settleLetter(letter(OPEN, FALSE), [{ sentence: FALSE, problem: "", better }], facts, ADVERT, JOB);
    assert.equal(settle("I collected water samples from six sites.").reworded, 1);
    assert.equal(settle("I won an award for piloting helicopters across Norway.").removed, 1);
  } },
  { name: "reciting the advertisement or arguing the fit is caught, plain telling and courtesy are not", run: () => {
    for (const text of ["Your role requires strong record keeping.", "I mapped results in QGIS, which aligns with your team's needs.", "These experiences demonstrate my ability to work alone.", "Excellent communication is essential.", "You need experience leading projects.", "I speak Swedish, as required by the role.", "This experience taught me how to balance clarity with depth.", "I opened the cafe three mornings a week, showing reliability and attention to detail."]) assert.equal(hollowSentences(letter(text)).length, 1, text);
    for (const text of [OPEN, TRUE, "I would welcome the chance to talk about the role.", "I have not worked from boats, and I would need training for that part of the role.", "I look forward to hearing from you."]) assert.equal(hollowSentences(letter(text)).length, 0, text);
  } },
  { name: "the true half of a sentence survives", run: () => {
    const text = "At Creek Trust I mapped the results in QGIS, which aligns with your team's needs.";
    const settled = settleLetter(letter(OPEN, text), hollowSentences(letter(text)), facts, ADVERT, JOB);
    assert.equal(body(settled.content), `${OPEN} At Creek Trust I mapped the results in QGIS.`);
  } },
  { name: "a letter always says which role it is for", run: () => {
    const settled = settleLetter(letter(FALSE, TRUE), [{ sentence: FALSE, problem: "", better: "" }], facts, ADVERT, JOB);
    assert.match(body(settled.content), /^I am applying for the Environmental Officer role at Harrow Council\./);
  } },
  { name: "the same sentence is not told twice", run: () => assert.equal(body(settleLetter(letter(OPEN, TRUE, TRUE), [], facts, ADVERT, JOB).content), `${OPEN} ${TRUE}`) },
  { name: "a thin letter is asked for again unless a short one was wanted", run: () => {
    const rich = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Creek Trust", role: "Officer", timeFrom: "2019", timeTo: "2022", description: "Collected water samples from sites and wrote notes about them. ".repeat(20) }] });
    assert.match(tooShort(letter(OPEN), rich, "Write a letter") ?? "", /Write 200 to 280/);
    assert.equal(tooShort(letter(OPEN), rich, "Keep it brief"), null);
    assert.equal(tooShort(letter(OPEN), facts, "Write a letter"), null);
  } },
  { name: "the person named in the greeting goes in the address too", run: () => {
    const named = letter(OPEN);
    named.letter!.greeting = "Dear Dr Okafor,";
    assert.deepEqual(addressLetter(named, "Address it to Dr Ngozi Okafor", JOB.company).letter!.recipient, ["Dr Ngozi Okafor", JOB.company]);
    for (const greeting of ["Dear Ms Priya Raman, Director of Nursing,", "Dear Ms Raman,"]) {
      const posted = { ...named, letter: { ...named.letter!, greeting } };
      const done = addressLetter(posted, "Write it and address it to Ms Priya Raman, Director of Nursing, who is the hiring manager", JOB.company).letter!;
      assert.deepEqual([done.greeting, ...done.recipient], ["Dear Ms Raman,", "Ms Priya Raman", "Director of Nursing", JOB.company]);
    }
    assert.deepEqual(addressLetter(letter(OPEN), "Write a letter", JOB.company).letter!.recipient, ["Hiring team", JOB.company]);
  } },
  { name: "a letter in another language gets its own sign-off", run: () => {
    const spanish = letter("En mi trabajo en Creek Trust recogí 48 muestras de agua en seis lugares y preparé los mapas de resultados con QGIS para todo el equipo durante tres años, siempre con notas claras.");
    const done = addressLetter(spanish, "Write the letter in Spanish", JOB.company).letter!;
    assert.equal(done.closing, "Atentamente,");
    assert.match(done.greeting, /^Estimado/);
    assert.deepEqual(done.recipient, [JOB.company]);
  } },
  { name: "without a model the letter is still told from the person's own work", run: () => {
    const body = plainLetter(two, { jobTitle: JOB.jobTitle, company: JOB.company, jobText: "collect water samples and map results in QGIS" }).letter!.paragraphs.map((item) => item.text).join(" ");
    assert.match(body, /, I collected 48 water samples from six sites/i);
    assert.match(body, /At Corner Bean Cafe, I opened the cafe/);
    assert.ok(body.indexOf("48 water") < body.indexOf("Corner Bean"), "the work closest to the job comes first");
  } },
  { name: "a letter left thin is filled with work it has not told yet, before the closing words", run: () => {
    const thin = letter("I am applying for the role. I collected 48 water samples from six sites and mapped the results in QGIS.");
    thin.letter!.paragraphs.push({ id: "l9", text: "I would welcome the chance to talk.", sourceIds: [], origin: "rewritten" });
    const full = fillLetter(thin, two, { jobTitle: "", jobText: "" }, "Write the letter").letter!.paragraphs.map((item) => item.text);
    assert.equal(full.length, 3);
    assert.match(full[1], /Corner Bean Cafe/);
    assert.match(full[2], /welcome/);
    assert.equal(fillLetter(thin, two, { jobTitle: "", jobText: "" }, "Keep it to 60 words").letter!.paragraphs.length, 2);
  } },
  { name: "of two drafts the one with filler or without a person in it has more faults", run: () => {
    const count = (text: string) => draftFaults({ ...letter(text), letter: { ...letter(text).letter!, paragraphs: [{ id: "l1", text, sourceIds: ["e1", "e2"], origin: "rewritten" }] } }, two, ADVERT, { jobTitle: "" }, "short");
    assert.equal(count("I collected 48 water samples from six sites. I mapped the results in QGIS. I opened the cafe three mornings a week."), 0);
    assert.ok(count("The cafe was opened three mornings a week and the till was balanced. Two new staff were trained.") >= 3);
    assert.ok(count("I opened the cafe three mornings a week, demonstrating my experience. This directly addresses your need for care. I balanced the till.") >= 2);
  } },
  { name: "a unit code is not billions", run: () => {
    assert.deepEqual(inventedFigures("Based at Unit 3", "Based at Unit 3B"), []);
    assert.equal(inventedFigures("Ran a team", "Ran a $3B fund").length, 1);
  } },
  { name: "one piece of work is not told twice in a job", run: () => {
    const block = (text: string, i: number): TextBlock => ({ id: `e1.${i}`, text, sourceIds: ["e1"], origin: "rewritten" });
    const tell = (...lines: string[]) => withoutRepeats(lines.map(block)).length;
    assert.equal(tell("Developed the route search API in TypeScript achieving 900 requests per second at peak load.", "Built the route search API in TypeScript, serving 900 requests a second at peak."), 1);
    assert.equal(tell("Built the route search API in TypeScript, serving 900 requests a second.", "Built the driver app in TypeScript with two designers."), 2);
    assert.equal(tell("Trained 12 new staff on the front desk system.", "Trained 30 new staff on the front desk system."), 2);
  } },
  { name: "a criterion copied out after its label goes, and the label and the example stay", run: () => {
    const advert = { ...ADVERT, text: "Essential: 1. Experience planning and delivering water monitoring, including reporting. 2. Knowledge of safe work on boats." };
    const said = dropRecital(letter("Water monitoring: Experience planning and delivering water monitoring, including reporting. At Creek Trust I collected 48 water samples from six sites.", "Mapping: I mapped the results in QGIS."), advert).letter!.paragraphs.map((item) => item.text);
    assert.deepEqual(said, ["Water monitoring: At Creek Trust I collected 48 water samples from six sites.", "Mapping: I mapped the results in QGIS."]);
  } },
  { name: "a paragraph keeps its label when the first sentence is taken out", run: () => {
    const first = `Safe work: ${FALSE}`;
    const { content } = settleLetter(letter(OPEN, `${first} ${TRUE}`), [{ sentence: first, problem: "no proof", better: "" }], facts, ADVERT, JOB);
    assert.equal(content.letter!.paragraphs[1].text, `Safe work: ${TRUE}`);
  } },
  { name: "admitting a gap does not let the claim after it through unchecked", run: async () => {
    const sentence = "While I have not worked from boats, I successfully applied boat safety principles on the creek.";
    const verdicts = await proveLetter(answering([{ n: 1, claims: "x", verdict: "part", unproved: "successfully applied boat safety principles", better: "" }]), { content: letter(sentence), facts, advert: ADVERT });
    assert.deepEqual(verdicts.map((item) => item.sentence), [sentence]);
  } },
  { name: "a long letter is checked in parts and every part counts", run: async () => {
    const many = Array.from({ length: 13 }, (_, i) => `I counted ${i + 2} birds at the pond.`);
    let asked = 0;
    const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ prompt }) => {
      asked += 1;
      const lines = [...prompt.matchAll(/(\d+)\. I counted/g)].map((match) => Number(match[1]));
      return JSON.stringify({ sentences: lines.map((n) => ({ n, claims: "counted birds", proof: "", verdict: "none", unproved: "", better: "" })) });
    } };
    const verdicts = await proveLetter(deps, { content: letter(many.join(" ")), facts, advert: ADVERT });
    assert.equal(asked, 2);
    assert.deepEqual(verdicts.map((item) => item.sentence), many);
  } },
  { name: "a malformed part of a long letter falls back without discarding a complete part", run: async () => {
    const many = Array.from({ length: 13 }, (_, i) => `I counted ${i + 2} birds at the pond.`);
    let asked = 0, unchecked = 0;
    const deps: AgentDeps = { checkClaims: async () => null, complete: async ({ prompt }) => {
      asked += 1;
      const numbers = [...prompt.matchAll(/(\d+)\. I counted/g)].map((match) => Number(match[1]));
      const chosen = prompt.includes("I counted 2 birds") ? numbers.slice(0, 1) : numbers;
      return JSON.stringify({ sentences: chosen.map((n) => ({ n, claims: "counted birds", proof: "", verdict: "none", unproved: "", better: "" })) });
    } };
    const verdicts = await proveLetter(deps, { content: letter(many.join(" ")), facts, advert: ADVERT, onUnchecked: () => { unchecked += 1; } });
    assert.equal(asked, 3);
    assert.equal(unchecked, 1);
    assert.deepEqual(verdicts.map((item) => item.sentence), many);
  } },
]);
