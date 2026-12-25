import { readFileSync } from "node:fs";
import path from "node:path";

type Fixture = { id: string; source: string; rewrite: string; supported: boolean; labels: string[] };
const rows = JSON.parse(readFileSync(path.join(__dirname, "fixtures/grounding-heldout-v1.json"), "utf8")) as Fixture[];
// This is the discarded experiment, not the product's grounding logic. Its omissions are intentional for reproducibility.
const aliases: Array<[RegExp, string]> = [[/\bfortnightly\b|\bevery two weeks\b/g, "two weeks"], [/\bgathered\b|\bcollected\b/g, "collected"], [/\bcreated\b|\bbuilt\b/g, "built"], [/\bfinancial\b|\bfinance\b/g, "finance"], [/\bmonthly\b|\beach month\b/g, "monthly"]];
const stop = new Set("the a an to of for in on and or with by from which that this it its they their i we you did not".split(" "));
function words(value: string): string[] {
  let text = value.toLowerCase();
  for (const [pattern, replacement] of aliases) text = text.replace(pattern, replacement);
  return (text.match(/[a-z]+/g) ?? []).filter((word) => word.length > 2 && !stop.has(word));
}
const results = rows.map((row) => {
  const source = new Set(words(row.source));
  const flagged = [...new Set(words(row.rewrite))].some((word) => !source.has(word));
  return { id: row.id, supported: row.supported, flagged };
});
const count = (supported: boolean, flagged: boolean) => results.filter((row) => row.supported === supported && row.flagged === flagged).length;
console.log(JSON.stringify({ experiment: "strict-token-prototype", fixtureVersion: "grounding-heldout-v1", counts: { trueFlags: count(false, true), missedUnsupported: count(false, false), falseFlags: count(true, true), supportedKept: count(true, false) }, results }, null, 2));
