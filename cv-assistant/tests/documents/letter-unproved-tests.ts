import assert from "node:assert/strict";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { proveLetter, settleLetter, unprovable } from "../../src/lib/documents/letter";
import type { ContentDoc, FactSnapshot } from "../../src/lib/documents/types";
import { runSuite } from "./harness";

const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", timeFrom: "2024", description: "Reported to the board." }, { companyName: "Other", role: "Engineer", timeFrom: "2020", description: "Built a delivery dashboard." }] });
const letter = (text: string, sourceIds = ["e1"], own: FactSnapshot = facts): ContentDoc => ({ ...verbatimContent("letter", own), letter: { date: "", recipient: [], greeting: "Dear hiring team,", closing: "Kind regards,", paragraphs: [{ id: "l1", text, sourceIds, origin: "rewritten" }] } });
const unchecked = (text: string, sourceIds = ["e1"]) => unprovable(letter(text, sourceIds), facts);

void runSuite("letter-unproved", [
  { name: "an unsupported non-English personal sentence is not cleared when proof is unavailable", run: () => {
    const sentence = "Trabajé en finanzas mensuales para clientes.";
    assert.deepEqual(unchecked(sentence).map((item) => item.sentence), [sentence]);
  } },
  { name: "an unsupported English modifier is not cleared by word overlap", run: () => {
    const sentence = "I reported efficiently to the board.";
    assert.deepEqual(unchecked(sentence).map((item) => item.sentence), [sentence]);
  } },
  { name: "whole cited source wording and a first-person copy remain", run: () => {
    assert.deepEqual(unchecked("Reported to the board."), []);
    assert.deepEqual(unchecked("I reported to the board."), []);
    const spanish = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Trabajé con clientes." }] });
    assert.deepEqual(unprovable(letter("Trabajé con clientes.", ["e1"], spanish), spanish), []);
  } },
  { name: "a different source cannot prove the sentence", run: () => {
    const sentence = "I reported to the board.";
    const verdicts = unchecked(sentence, ["e2"]);
    assert.deepEqual(verdicts.map((item) => item.sentence), [sentence]);
    assert.equal(verdicts[0]?.better, "");
  } },
  { name: "an English application, employer description and honest gap remain", run: () => {
    assert.deepEqual(unchecked("I am applying for the Analyst role."), []);
    assert.deepEqual(unchecked("Your team supports its customers."), []);
    assert.deepEqual(unchecked("I have not worked in finance."), []);
    const hidden = "I would like to mention that I led finance projects.";
    assert.deepEqual(unchecked(hidden).map((item) => item.sentence), [hidden]);
  } },
  { name: "an honest gap survives when the following unchecked claim is restored", run: () => {
    const content = letter("I have not worked in finance, but I reported efficiently to the board.");
    const verdicts = unprovable(content, facts);
    assert.deepEqual(verdicts.map((item) => item.sentence), ["I reported efficiently to the board."]);
    const settled = settleLetter(content, verdicts, facts, { text: "", job: "" }, { jobTitle: "", company: "" });
    assert.equal(settled.content.letter?.paragraphs[0]?.text, "I have not worked in finance. I reported to the board.");
    assert.equal(settled.restored, 1);
  } },
  { name: "a sole cited source is left out when a foreign sentence cannot be checked", run: () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Worked with clients." }] });
    const content = letter("Trabajé en finanzas mensuales para clientes.", ["e1"], own);
    const verdicts = unprovable(content, own);
    assert.equal(verdicts[0]?.better, "");
    const settled = settleLetter(content, verdicts, own, { text: "", job: "" }, { jobTitle: "", company: "" });
    assert.equal(settled.content.letter?.paragraphs.length, 0);
    assert.equal(settled.removed, 1);
    const unmarked = settleLetter(content, [{ sentence: content.letter!.paragraphs[0].text, problem: "unproved", better: "I worked with clients." }], own, { text: "", job: "" }, { jobTitle: "", company: "" });
    assert.equal(unmarked.content.letter?.paragraphs.length, 0);
  } },
  { name: "multiple unrelated source sentences do not invite an arbitrary replacement", run: () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Worked with clients. Prepared invoices." }] });
    const verdicts = unprovable(letter("Trabajé en finanzas mensuales para clientes.", ["e1"], own), own);
    assert.equal(verdicts[0]?.better, "");
  } },
  { name: "a duplicate source replacement is counted as removed, not restored", run: () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Worked with clients." }] });
    const content = letter("I worked with clients. Trabajé en finanzas mensuales para clientes.", ["e1"], own);
    const settled = settleLetter(content, unprovable(content, own), own, { text: "", job: "" }, { jobTitle: "", company: "" });
    assert.equal(settled.content.letter?.paragraphs[0]?.text, "I worked with clients.");
    assert.equal(settled.restored, 0);
    assert.equal(settled.removed, 1);
  } },
  { name: "a doubted claim stays doubted when the profile words are reordered or negated", run: async () => {
    // Model answers captured from a live run: it said "none" each time, and the code used to overrule it on shared words alone.
    const cases = [
      ["My supervisor coached me on report writing.", "I coached my supervisor on report writing.", "I coached my supervisor on report writing."],
      ["The clinic manager approved every roster I drafted.", "I approved every roster the clinic manager drafted.", "approved every roster the clinic manager drafted"],
      ["Never worked with children or in schools.", "I have worked with children in schools.", "I have worked with children in schools."],
      ["The audit found no errors in my reconciliations.", "The audit found errors in my reconciliations.", "errors in my reconciliations"],
    ];
    for (const [source, claim, unproved] of cases) {
      const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: source }] });
      const deps = { complete: async () => JSON.stringify({ sentences: [{ n: 1, claims: claim, proof: "", verdict: "none", unproved, better: "" }] }) } as unknown as Parameters<typeof proveLetter>[0];
      const verdicts = await proveLetter(deps, { content: letter(claim, ["e1"], own), facts: own, advert: { text: "", job: "" } });
      assert.deepEqual(verdicts.map((item) => item.sentence), [claim], claim);
    }
  } },
]);
