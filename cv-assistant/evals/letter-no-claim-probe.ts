import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { proveLetter } from "../src/lib/documents/letter";
import type { AgentDeps } from "../src/lib/documents/agent";
import type { ContentDoc } from "../src/lib/documents/types";

type Case = { id: string; source: string; text: string; label: "CLAIM" | "NO_CLAIM" };
// Diagnostic: the fake proof always mislabels every sentence as no claim. This is not a model error rate.
async function main() {
  const precision = process.argv.includes("--precision");
  const fixture = precision ? "letter-no-claim-precision-v1" : "letter-no-claim-v1";
  const cases = JSON.parse(readFileSync(join(__dirname, `fixtures/${fixture}.json`), "utf8")) as Case[];
  assert.equal(cases.length, precision ? 22 : 24);
  assert.equal(new Set(cases.map((item) => item.id)).size, cases.length);
  const fake: AgentDeps = { checkClaims: async () => null, complete: async () => JSON.stringify({ sentences: [{ n: 1, claims: "", proof: "", verdict: "no claim", unproved: "", better: "" }] }) };
  const results = [];
  for (const item of cases) {
    const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: item.source }] });
    const content: ContentDoc = { ...verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "", closing: "", paragraphs: [{ id: "l1", text: item.text, sourceIds: ["e1"], origin: "rewritten" }] } };
    const verdicts = await proveLetter(fake, { content, facts, advert: { text: "", job: "" } });
    results.push({ id: item.id, label: item.label, flagged: verdicts.length > 0, replacement: verdicts.map((verdict) => verdict.better) });
  }
  console.log(JSON.stringify({ fixture, assumption: "fake proof labels every sentence no claim", counts: { claimsFlagged: results.filter((item) => item.label === "CLAIM" && item.flagged).length, claims: results.filter((item) => item.label === "CLAIM").length, nonclaimsFlagged: results.filter((item) => item.label === "NO_CLAIM" && item.flagged).length, nonclaims: results.filter((item) => item.label === "NO_CLAIM").length }, results }, null, 2));
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
