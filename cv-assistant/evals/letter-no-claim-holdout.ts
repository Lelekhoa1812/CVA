import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSentences } from "../src/lib/text/sentences";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { proveLetter, settleLetter } from "../src/lib/documents/letter";
import type { AgentDeps } from "../src/lib/documents/agent";
import type { ContentDoc } from "../src/lib/documents/types";

type Case = { id: string; text: string; label: "claim" | "non_claim" | "mixed"; clauses?: Array<{ text: string; label: string }> };
async function main() {
  const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures/letter-no-claim-holdout-v1.json"), "utf8")) as { items: Case[] };
  assert.equal(fixture.items.length, 30);
  const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: "Maintained records." }] });
  const results = [];
  for (const item of fixture.items) {
    const content: ContentDoc = { ...verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "", closing: "", paragraphs: [{ id: "l1", text: item.text, sourceIds: ["e1"], origin: "rewritten" }] } };
    const count = splitSentences(item.text).length;
    const fake: AgentDeps = { checkClaims: async () => null, complete: async () => JSON.stringify({ sentences: Array.from({ length: count }, (_, i) => ({ n: i + 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" })) }) };
    const verdicts = await proveLetter(fake, { content, facts, advert: { text: "", job: "" } });
    const settled = settleLetter(content, verdicts, facts, { text: "", job: "" }, { jobTitle: "", company: "" });
    const output = settled.content.letter?.paragraphs.map((part) => part.text).join(" ") ?? "";
    results.push({ id: item.id, label: item.label, flagged: verdicts.length > 0, flaggedSentences: verdicts.map((verdict) => verdict.sentence), output });
  }
  console.log(JSON.stringify({ fixture: "letter-no-claim-holdout-v1", assumption: "fake proof labels every sentence no claim; unrelated synthetic profile tests the trigger", counts: { claimsFlagged: results.filter((item) => item.label === "claim" && item.flagged).length, claims: results.filter((item) => item.label === "claim").length, nonclaimsFlagged: results.filter((item) => item.label === "non_claim" && item.flagged).length, nonclaims: results.filter((item) => item.label === "non_claim").length }, results }, null, 2));
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
