import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildSnapshot, verbatimContent } from "../src/lib/documents/facts";
import { readPdf } from "../src/lib/documents/pdf-read";
import { renderDesigned } from "../src/lib/documents/render";
import { seedDesign } from "../src/lib/documents/templates";
import { LINH } from "../tests/documents/people";

// Offline synthetic fixture. Extraction does not establish visual or assistive-technology quality.
async function main() {
  const directory = process.argv[2];
  if (!directory) throw new Error("Pass a scratch output directory for the synthetic PDF and page images.");
  const facts = buildSnapshot(LINH);
  const rendered = await renderDesigned({ design: seedDesign("harbour"), content: verbatimContent("resume", facts), facts, maxPages: null });
  const pdf = await readPdf(rendered.pdf);
  const extracted = pdf.pages.map((page) => page.text).join("\n");
  const expected = [LINH.name, LINH.school, "Công ty Hoa Sen", "Kế toán tổng hợp", "Quản lý sổ cái và báo cáo tháng.", "Tiếng Việt"];
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "linh-resume.pdf"), rendered.pdf);
  rendered.images.forEach((image, index) => writeFileSync(join(directory, `linh-resume-${index + 1}.png`), image.png));
  console.log(JSON.stringify({ checks: rendered.checks, pageCount: pdf.pageCount, dimensions: rendered.images.map(({ width, height }) => [width, height]), strings: expected.map((value) => ({ value, found: extracted.includes(value) })) }, null, 2));
  assert.equal(rendered.checks.passed, true, "render quality checks failed");
  for (const value of expected) assert.ok(extracted.includes(value), `PDF text did not retain: ${value}`);
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
