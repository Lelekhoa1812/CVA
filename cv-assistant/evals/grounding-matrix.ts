import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { checkContent, repairContent } from "../src/lib/documents/grounding";
import { proveLines } from "../src/lib/documents/letter";
import type { AgentDeps } from "../src/lib/documents/agent";
import type { TextBlock } from "../src/lib/documents/types";

type Fixture = { id: string; category: string; sources: string[]; rewrite: string; expected: "supported" | "unsupported"; summary?: boolean };
type Result = { id: string; category: string; expected: Fixture["expected"]; flagged: boolean; rewriteRetained: boolean; output: string | null; reasons: string[] };
const fixtures = JSON.parse(readFileSync(path.join(__dirname, "fixtures/grounding-matrix-v1.json"), "utf8")) as Fixture[];
const proofMisses: AgentDeps = { complete: async () => JSON.stringify({ lines: [{ n: 1, added: "" }] }), checkClaims: async () => null };

async function main() {
  assert.equal(new Set(fixtures.map((item) => item.id)).size, fixtures.length, "fixture IDs must be unique");
  const results: Result[] = [];
  for (const item of fixtures) {
    assert.ok(item.sources.length && item.rewrite && ["supported", "unsupported"].includes(item.expected), item.id);
    const facts = buildSnapshot({ name: "Test Person", experiences: item.sources.map((description, index) => ({ companyName: `Example ${index + 1}`, role: "Analyst", timeFrom: String(2024 - index), description })) });
    const content = verbatimContent("resume", facts);
    const block: TextBlock = { id: item.summary ? "s" : "e1.1", text: item.rewrite, sourceIds: item.summary ? facts.experience.map((entry) => entry.id) : ["e1"], origin: "rewritten" };
    if (item.summary) content.summary = block;
    else content.experience[0].bullets = [block];
    const deterministic = checkContent(content, facts);
    const proof = await proveLines(proofMisses, { content, facts });
    const problems = [...deterministic, ...proof.problems].filter((problem) => problem.blockId === block.id);
    const repaired = repairContent(content, facts, problems);
    const after = item.summary ? repaired.content.summary?.text ?? null : repaired.content.experience[0].bullets[0]?.text ?? null;
    results.push({ id: item.id, category: item.category, expected: item.expected, flagged: problems.length > 0, rewriteRetained: after === item.rewrite, output: after, reasons: [...new Set(problems.map((problem) => problem.problem))] });
  }
  const count = (expected: Fixture["expected"], flagged: boolean) => results.filter((item) => item.expected === expected && item.flagged === flagged).length;
  const tp = count("unsupported", true), fn = count("unsupported", false), fp = count("supported", true), tn = count("supported", false);
  console.log(JSON.stringify({ fixtureVersion: "grounding-matrix-v1", assumption: "fake proof incorrectly reports no additions", counts: { trueFlags: tp, missedUnsupported: fn, falseFlags: fp, supportedKept: tn }, precision: tp + fp ? tp / (tp + fp) : null, recall: tp + fn ? tp / (tp + fn) : null, supportedRewriteRetention: tn + fp ? tn / (tn + fp) : null, results }, null, 2));
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
