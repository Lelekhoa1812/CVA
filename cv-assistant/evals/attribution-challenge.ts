import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { buildSnapshot } from "../src/lib/documents/facts";
import { checkBlock } from "../src/lib/documents/grounding";

type Fixture = { id: string; source: string; rewrite: string; supported: boolean; label: string };
const fixtureFile = basename(process.argv[2] ?? "attribution-challenge-v1.json");
const fixtures = JSON.parse(readFileSync(join(__dirname, "fixtures", fixtureFile), "utf8")) as Fixture[];
const results = fixtures.map(({ id, source, rewrite, supported, label }) => {
  const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: source }] });
  const problem = checkBlock({ id: "e1.1", text: rewrite, sourceIds: ["e1"], origin: "rewritten" }, facts);
  return { id, label, supported, flagged: Boolean(problem), problem: problem?.problem ?? null };
});
console.log(JSON.stringify({
  fixtureVersion: fixtureFile.replace(/\.json$/, ""),
  assumption: "direct deterministic check; any model proof is assumed to miss the change",
  counts: {
    flaggedUnsupported: results.filter((item) => !item.supported && item.flagged).length,
    unsupported: results.filter((item) => !item.supported).length,
    retainedSupported: results.filter((item) => item.supported && !item.flagged).length,
    supported: results.filter((item) => item.supported).length,
  },
  results,
}, null, 2));
