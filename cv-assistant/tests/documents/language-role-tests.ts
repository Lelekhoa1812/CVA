import assert from "node:assert/strict";
import { buildSnapshot } from "../../src/lib/documents/facts";
import { checkBlock } from "../../src/lib/documents/grounding";
import { runSuite } from "./harness";

const check = (source: string, text: string) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: source }] }));
const source = "The safety briefing was delivered in Mandarin, with written materials in English.";
void runSuite("language roles", [
  { name: "a swap of two explicit language roles is uncertain", run: () => {
    assert.ok(check(source, "The safety briefing was delivered in English, with written materials in Mandarin."));
    assert.ok(check(source, "The safety briefing was delivered in Mandarin, with written materials in Mandarin."));
  } },
  { name: "the original pairing and unrelated statements remain", run: () => {
    assert.equal(check(source, source), null);
    assert.equal(check("The safety briefing was delivered in English, with written materials in Mandarin.", "The safety briefing was delivered in English, with written materials in Mandarin."), null);
    assert.equal(check("The briefing was delivered in English.", "The briefing was delivered in English."), null);
    assert.equal(check("The safety briefing was delivered in Mandarin, with written materials in English.", "The report was delivered in English, with written materials in Mandarin."), null);
  } },
]);
