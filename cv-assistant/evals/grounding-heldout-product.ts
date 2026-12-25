import { readFileSync } from "node:fs";
import path from "node:path";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { checkContent } from "../src/lib/documents/grounding";
import { proveLines } from "../src/lib/documents/letter";
import type { AgentDeps } from "../src/lib/documents/agent";
import type { TextBlock } from "../src/lib/documents/types";

type Fixture = { id: string; source: string; rewrite: string; supported: boolean };
type Result = { id: string; supported: boolean; flagged: boolean; reasons: string[] };
const rows = JSON.parse(readFileSync(path.join(__dirname, "fixtures/grounding-heldout-v1.json"), "utf8")) as Fixture[];
const proofMisses: AgentDeps = { complete: async () => JSON.stringify({ lines: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, added: "" })) }), checkClaims: async () => null };

async function main() {
  const results: Result[] = [];
  for (const row of rows) {
    const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: row.source }] });
    const content = verbatimContent("resume", facts);
    const block: TextBlock = { id: "e1.1", text: row.rewrite, sourceIds: ["e1"], origin: "rewritten" };
    content.experience[0].bullets = [block];
    const problems = [...checkContent(content, facts), ...(await proveLines(proofMisses, { content, facts })).problems].filter((item) => item.blockId === block.id);
    results.push({ id: row.id, supported: row.supported, flagged: problems.length > 0, reasons: [...new Set(problems.map((item) => item.problem))] });
  }
  const count = (supported: boolean, flagged: boolean) => results.filter((row) => row.supported === supported && row.flagged === flagged).length;
  console.log(JSON.stringify({ fixtureVersion: "grounding-heldout-v1", assumption: "fake proof incorrectly reports no additions", counts: { trueFlags: count(false, true), missedUnsupported: count(false, false), falseFlags: count(true, true), supportedKept: count(true, false) }, results }, null, 2));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
