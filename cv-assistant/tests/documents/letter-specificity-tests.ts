import assert from "node:assert/strict";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { checkBlock, checkContent, repairContent } from "../../src/lib/documents/grounding";
import { personalClaims } from "../../src/lib/documents/specificity";
import type { ContentDoc, FactSnapshot, TextBlock } from "../../src/lib/documents/types";
import { runSuite } from "./harness";

const own = (description: string) => buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example Health", role: "Analyst", description }] });
const advert = { text: "The role requires monthly finance reporting and healthcare experience.", job: "Analyst at Example Employer" };
const block = (text: string): TextBlock => ({ id: "l1", text, sourceIds: ["e1"], origin: "rewritten" });
const check = (text: string, facts: FactSnapshot) => checkBlock(block(text), facts, advert);
const letter = (text: string, facts: FactSnapshot): ContentDoc => ({ ...verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "Dear hiring team,", closing: "Kind regards,", paragraphs: [block(text)] } });

void runSuite("letter-specificity", [
  { name: "a personal detail absent from cited facts is refused even when the advert asks for it", run: () => {
    assert.ok(check("I reported monthly to the board.", own("Reported to the board.")));
    assert.ok(check("I prepared finance reports for customers.", own("Prepared reports for customers.")));
    assert.ok(check("My experience includes monthly reports for the board.", own("Reported to the board.")));
    assert.ok(check("I prepared reports before launch.", own("Prepared reports after launch.")));
  } },
  { name: "supported personal paraphrases and employer descriptions stay", run: () => {
    assert.equal(check("I prepared reports for customers each month.", own("Prepared monthly reports for customers.")), null);
    assert.equal(check("Your role requires monthly finance reporting.", own("Reported to the board.")), null);
    assert.equal(check("Your team prepared reports before launch.", own("Prepared reports after launch.")), null);
    assert.equal(check("I am applying for the finance role.", own("Reported to the board.")), null);
    assert.equal(check("My application is for a finance role.", own("Reported to the board.")), null);
    assert.equal(check("I am keen to learn healthcare reporting.", own("Reported to the board.")), null);
    assert.equal(check("I admire how Example Health serves regional hospitals.", own("Reported to the board.")), null);
  } },
  { name: "an honest gap remains but a separate personal claim is still checked", run: () => {
    const facts = own("Reported to the board.");
    assert.equal(check("I have not worked in finance.", facts), null);
    assert.equal(check("I don't have finance experience.", facts), null);
    assert.ok(check("I don't have finance experience, but I reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance, but I reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance, but reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance; I reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance but I reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance and reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance and have reported monthly to the board.", facts));
    assert.ok(check("I have not worked in finance and was responsible for monthly reports.", facts));
    assert.deepEqual(personalClaims("My work did not include retail and involved monthly reports."), ["My work involved monthly reports."]);
    assert.deepEqual(personalClaims("I was supported by the team and reported monthly to the board."), ["I was supported by the team.", "I reported monthly to the board."]);
    assert.deepEqual(personalClaims("I designed and developed reports."), ["I designed and developed reports."]);
    assert.ok(check("I am certified in healthcare.", own("Not certified in healthcare.")));
  } },
  { name: "repair uses an unambiguous cited source sentence and explains the substitution", run: () => {
    const facts = own("Reported to the board.");
    const content = letter("At Example Health, I reported monthly to the board.", facts);
    const repaired = repairContent(content, facts, checkContent(content, facts, advert), advert);
    assert.equal(repaired.content.letter?.paragraphs[0]?.text, "I reported to the board.");
    assert.match(repaired.notes.join(" "), /profile wording/i);
    for (const text of ["I have not worked in finance, but reported monthly to the board.", "I have not worked in finance but I reported monthly to the board.", "I have not worked in finance; I reported monthly to the board.", "I have not worked in finance and reported monthly to the board.", "I have not worked in finance and have reported monthly to the board."]) {
      const gap = letter(text, facts);
      const fixedGap = repairContent(gap, facts, checkContent(gap, facts, advert), advert);
      assert.equal(fixedGap.content.letter?.paragraphs[0]?.text, "I have not worked in finance. I reported to the board.");
    }
  } },
  { name: "a passive source is not turned into a first-person action", run: () => {
    const facts = own("Reported by my manager to the board.");
    const content = letter("I reported monthly to the board.", facts);
    const repaired = repairContent(content, facts, checkContent(content, facts, advert), advert);
    assert.equal(repaired.content.letter?.paragraphs[0]?.text, "Reported by my manager to the board.");
  } },
  { name: "a tied source is not guessed when repairing a letter", run: () => {
    const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "Prepared customer reports for sales." }, { companyName: "Second", role: "Analyst", timeFrom: "2020", description: "Prepared customer reports for logistics." }] });
    const content = letter("I prepared customer reports monthly.", facts);
    content.letter!.paragraphs[0].sourceIds = ["e1", "e2"];
    const repaired = repairContent(content, facts, checkContent(content, facts, advert), advert);
    assert.equal(repaired.content.letter?.paragraphs.length, 0);
    assert.match(repaired.notes.join(" "), /left out/i);
  } },
  { name: "a cited profile summary can supply the original sentence", run: () => {
    const facts = buildSnapshot({ name: "Test Person", profileSummary: "Reported to the board." });
    const content = letter("I reported monthly to the board.", facts);
    content.letter!.paragraphs[0].sourceIds = ["summary"];
    const repaired = repairContent(content, facts, checkContent(content, facts, advert), advert);
    assert.equal(repaired.content.letter?.paragraphs[0]?.text, "I reported to the board.");
  } },
]);
