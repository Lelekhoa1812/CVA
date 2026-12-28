import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildSnapshot } from "../src/lib/documents/facts";
import { sourceReplacement } from "../src/lib/documents/grounding";
import type { TextBlock } from "../src/lib/documents/types";

type Label = "same_event" | "different_event" | "ambiguous";
type Case = { id: string; profile: string; claim: string; label: Label };
type Candidate = { compareClauseFrames: (source: string, claim: string) => { decision: "match" | "no_match" | "abstain"; reasons: string[] } };
const fixture = JSON.parse(readFileSync(join(__dirname, "fixtures/source-correspondence-holdout-reviewed-v1.json"), "utf8")) as { cases: Case[] };
assert.equal(fixture.cases.length, 68);
assert.equal(new Set(fixture.cases.map((item) => item.id)).size, fixture.cases.length);
const candidatePath = process.argv[2];
// Optional local, explicitly supplied experimental code; never used by the app.
const candidate = candidatePath ? await import(pathToFileURL(resolve(candidatePath)).href) as Candidate : null;
const results = fixture.cases.map((item) => {
  const facts = buildSnapshot({ name: "Synthetic", experiences: [{ companyName: "Example", role: "Analyst", description: item.profile }] });
  const block: TextBlock = { id: "l1", text: item.claim, sourceIds: ["e1"], origin: "rewritten" };
  return { id: item.id, label: item.label, baselineSelected: Boolean(sourceReplacement(block, facts, item.claim, true)), candidate: candidate?.compareClauseFrames(item.profile, item.claim) ?? null };
});
const counts = Object.fromEntries((["same_event", "different_event", "ambiguous"] as const).map((label) => {
  const group = results.filter((item) => item.label === label);
  return [label, { total: group.length, baselineSelected: group.filter((item) => item.baselineSelected).length,
    ...(candidate ? Object.fromEntries((["match", "no_match", "abstain"] as const).map((decision) => [decision, group.filter((item) => item.candidate?.decision === decision).length])) : {}) }];
}));
console.log(JSON.stringify({ counts, results }, null, 2));
