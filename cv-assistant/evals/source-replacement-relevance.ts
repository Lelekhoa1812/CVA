import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSnapshot } from "../src/lib/documents/facts";
import { sourceReplacement } from "../src/lib/documents/grounding";
import type { TextBlock } from "../src/lib/documents/types";

type Pair = { id: string; label: "related" | "unrelated" | "ambiguous"; source: string; uncertain_claim: string };
// Synthetic topical-relevance diagnostic. A relevant source does not prove every detail of the claim.
const name = process.argv.includes("--specificity") ? "source-replacement-specificity-reviewed-v1" : process.argv.includes("--adversarial") ? "source-replacement-adversarial-v1" : "source-replacement-relevance-v1";
const fixture = JSON.parse(readFileSync(join(__dirname, `fixtures/${name}.json`), "utf8")) as { pairs: Pair[] };
assert.equal(fixture.pairs.length, name.includes("specificity") ? 20 : name.includes("adversarial") ? 16 : 24);
assert.equal(new Set(fixture.pairs.map((pair) => pair.id)).size, fixture.pairs.length);
const results = fixture.pairs.map((pair) => {
  const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: pair.source }] });
  const block: TextBlock = { id: "l1", text: pair.uncertain_claim, sourceIds: ["e1"], origin: "rewritten" };
  return { id: pair.id, label: pair.label, currentSingleSource: sourceReplacement(block, facts, pair.uncertain_claim), existingOverlapOnly: sourceReplacement(block, facts, pair.uncertain_claim, false), previousSoleSource: sourceReplacement(block, facts, pair.uncertain_claim, true) };
});
const counts = Object.fromEntries((["related", "unrelated", "ambiguous"] as const).map((label) => {
  const group = results.filter((item) => item.label === label);
  return [label, { total: group.length, currentSelected: group.filter((item) => item.currentSingleSource).length, overlapSelected: group.filter((item) => item.existingOverlapOnly).length }];
}));
console.log(JSON.stringify({ fixture: name, counts, results }, null, 2));
