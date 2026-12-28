import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSentences } from "../src/lib/text/sentences";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { proveLetter, settleLetter } from "../src/lib/documents/letter";
import type { AgentDeps } from "../src/lib/documents/agent";
import type { ContentDoc } from "../src/lib/documents/types";

type Case = { id: string; text: string; label: "positive_claim" | "positive" | "non_claim"; source: string };
async function main() {
  const fixture = process.argv.includes("--adversarial") ? "letter-no-claim-adversarial-v1" : process.argv.includes("--v4") ? "letter-no-claim-fresh-v4" : process.argv.includes("--v3") ? "letter-no-claim-fresh-v3" : "letter-no-claim-fresh-v2";
  const cases = JSON.parse(readFileSync(join(__dirname, `fixtures/${fixture}.json`), "utf8")) as Case[];
  assert.equal(cases.length, fixture.endsWith("v2") || fixture.includes("adversarial") ? 20 : 24);
  assert.equal(new Set(cases.map((item) => item.id)).size, cases.length);
  const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Maintained records." }] });
  const results = [];
  for (const item of cases) {
    const content: ContentDoc = { ...verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "", closing: "", paragraphs: [{ id: "l1", text: item.text, sourceIds: ["e1"], origin: "rewritten" }] } };
    const count = splitSentences(item.text).length;
    const fake: AgentDeps = { checkClaims: async () => null, complete: async () => JSON.stringify({ sentences: Array.from({ length: count }, (_, i) => ({ n: i + 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" })) }) };
    const verdicts = await proveLetter(fake, { content, facts, advert: { text: "", job: "" } });
    const settled = settleLetter(content, verdicts, facts, { text: "", job: "" }, { jobTitle: "", company: "" });
    results.push({ id: item.id, label: item.label, flagged: verdicts.length > 0, flaggedSentences: verdicts.map((verdict) => verdict.sentence), output: settled.content.letter?.paragraphs.map((part) => part.text).join(" ") ?? "" });
  }
  console.log(JSON.stringify({ fixture, assumption: "fake proof labels every sentence no claim; unrelated synthetic profile tests the trigger", counts: { claimsFlagged: results.filter((item) => item.label !== "non_claim" && item.flagged).length, claims: results.filter((item) => item.label !== "non_claim").length, nonclaimsFlagged: results.filter((item) => item.label === "non_claim" && item.flagged).length, nonclaims: results.filter((item) => item.label === "non_claim").length }, results }, null, 2));
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
