// Renders every seed for a person to look at: node ... tests/documents/render-all.ts <folder> [seed]
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { SEEDS, seedDesign } from "../../src/lib/documents/templates";
import { renderDesigned } from "../../src/lib/documents/render";
import { PRIYA } from "./people";
import { sampleLetter } from "./sample-letter";

async function main() {
  const folder = path.resolve(process.argv[2] || "document-samples");
  mkdirSync(folder, { recursive: true });
  const facts = buildSnapshot(PRIYA);
  for (const seed of SEEDS.filter((item) => !process.argv[3] || item.id === process.argv[3])) {
    for (const content of [verbatimContent("resume", facts), sampleLetter(facts)]) {
      const started = Date.now();
      const result = await renderDesigned({ design: seedDesign(seed.id), content, facts, maxPages: null });
      result.images.forEach((image, i) => writeFileSync(path.join(folder, `${seed.id}-${content.kind}-${i + 1}.png`), image.png));
      writeFileSync(path.join(folder, `${seed.id}-${content.kind}.pdf`), result.pdf);
      if (!result.checks.passed) process.exitCode = 1;
      console.log(`${result.checks.passed ? "PASS" : "FAIL"} ${seed.id} ${content.kind} pages=${result.checks.pageCount} fit=${result.fit} body=${result.checks.bodySizePt}pt fill=${result.checks.lastPageFill} pdf=${Math.round(result.pdf.length / 1024)}KB png=${Math.round(result.images[0].png.length / 1024)}KB ${Date.now() - started}ms ${result.checks.issues.map((issue) => `${issue.code}: ${issue.message}`).join(" | ")}`);
    }
  }
}
main().catch((error) => { console.error(error); process.exit(1); });
