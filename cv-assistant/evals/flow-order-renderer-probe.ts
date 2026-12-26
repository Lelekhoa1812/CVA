import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startingDesign } from "../src/lib/documents/agent";
import { blocksFor } from "../src/lib/documents/bind";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { completeLayout, readLayout } from "../src/lib/documents/layout";
import { readPdf } from "../src/lib/documents/pdf-read";
import { renderDesigned } from "../src/lib/documents/render";
import { seedDesign } from "../src/lib/documents/templates";
import { LONG } from "../tests/documents/people";
import { flowOrder } from "./flow-order-oracle";

// Independent expected anchors describe the original fixture; the negative control swaps two rendered bullets.
async function main() {
  const directory = process.argv[2];
  if (!directory) throw new Error("Pass a scratch output directory for the synthetic PDFs and page images.");
  mkdirSync(directory, { recursive: true });
  const facts = buildSnapshot(LONG);
  const content = verbatimContent("resume", facts);
  const anchors = content.experience.flatMap((entry) => entry.bullets.map((bullet) => bullet.text));
  const altered = structuredClone(content);
  [altered.experience[0].bullets[0], altered.experience[0].bullets[1]] = [altered.experience[0].bullets[1], altered.experience[0].bullets[0]];
  const base = startingDesign("resume", "ledger");
  const typed = { ...base, layout: completeLayout(readLayout({ rows: [{ columns: [{ width: 54, blocks: ["skills", "education"] }, { blocks: ["name", "headline", "experience"] }] }] }).layout!, "resume", blocksFor(content, facts)) };
  const legacy = seedDesign("atrium");
  assert.equal(legacy.columns, 2);
  assert.ok(legacy.sidebar.length > 0, "legacy fixture needs a declared sidebar");
  for (const [name, design] of [["typed", typed], ["legacy", legacy]] as const) {
    for (const [caseName, actual] of [["valid", content], ["reversed", altered]] as const) {
      const rendered = await renderDesigned({ design, content: actual, facts, maxPages: null });
      const pdf = await readPdf(rendered.pdf);
      const result = flowOrder(pdf, [{ id: "experience", anchors }]);
      writeFileSync(join(directory, `${name}-${caseName}.pdf`), rendered.pdf);
      rendered.images.forEach((image, index) => writeFileSync(join(directory, `${name}-${caseName}-${index + 1}.png`), image.png));
      console.log(JSON.stringify({ name, caseName, pages: pdf.pageCount, checks: rendered.checks, result }));
      assert.ok(pdf.pageCount > 1, `${name} ${caseName}: fixture must span pages`);
      assert.equal(rendered.checks.passed, true, `${name} ${caseName}: renderer checks`);
      const side = pdf.pages[0].lines.find((line) => /^skills$/i.test(line.text.trim()));
      const main = pdf.pages[0].lines.find((line) => /^experience$/i.test(line.text.trim()));
      assert.ok(side && main && Math.abs(side.x - main.x) > 100, `${name} ${caseName}: expected distinct visible columns`);
      assert.equal(result[0].status, caseName === "valid" ? "pass" : "reversed", `${name} ${caseName}`);
    }
  }
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
