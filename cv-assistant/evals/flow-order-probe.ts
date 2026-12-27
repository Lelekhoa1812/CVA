import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withChromium } from "../src/lib/documents/browser";
import { pdfToImages, readPdf } from "../src/lib/documents/pdf-read";
import { flowOrder, type Flow } from "./flow-order-oracle";

// Synthetic raw HTML, not a supported CVA layout or the frozen product comparison.
const css = "@page{size:A4;margin:18mm}body{font:12pt Arial}.page{height:255mm;break-after:page;display:grid;grid-template-columns:1fr 1fr;gap:15mm}.page:last-child{break-after:auto}.flow{display:flex;flex-direction:column;gap:24mm}p{margin:0}";
const paragraph = (text: string) => `<p>${text}</p>`;
const page = (left: string[], right: string[]) => `<div class="page"><div class="flow">${left.map(paragraph).join("")}</div><div class="flow">${right.map(paragraph).join("")}</div></div>`;
const flows = (left: string[], right: string[]): Flow[] => [{ id: "main", anchors: left }, { id: "side", anchors: right }];
const a = ["Amber first anchor", "Birch second anchor", "Cedar third anchor", "Dahlia fourth anchor"];
const b = ["Indigo side anchor", "Jade side anchor", "Khaki side anchor"];
const cases: Array<{ name: string; html: string; flows: Flow[]; statuses: string[] }> = [
  { name: "valid-interleaving", html: page(a.slice(0, 2), b.slice(0, 2)) + page(a.slice(2), b.slice(2)), flows: flows(a, b), statuses: ["pass", "pass"] },
  { name: "reversed-main", html: page([a[1], a[0]], b.slice(0, 2)) + page(a.slice(2), b.slice(2)), flows: flows(a, b), statuses: ["reversed", "pass"] },
  { name: "missing-anchor-reversed-remainder", html: page([a[1], a[0]], [b[0], b[1]]), flows: flows([a[0], a[2], a[1]], b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
  { name: "duplicate-anchor-reversed-remainder", html: page([a[1], a[0], a[2], a[2]], [b[0], b[1]]), flows: flows(a.slice(0, 3), b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
  { name: "duplicate", html: page([a[0], a[0], a[1]], [b[0], b[1]]), flows: flows(a.slice(0, 2), b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
  { name: "overlap", html: page(["Amber first anchor extended", a[1]], [b[0], b[1]]), flows: flows([a[0], "Amber first anchor extended", a[1]], b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
  { name: "cross-flow-duplicate-overlap", html: page(["Amber first anchor extended", a[0], a[1]], [b[1]]), flows: flows(a.slice(0, 2), ["Amber first anchor extended", b[1]]), statuses: ["indeterminate", "indeterminate"] },
  { name: "split", html: page(["Amber first", a[1]], [b[0]]) + page(["anchor continued"], [b[1]]), flows: flows(["Amber first anchor continued", a[1]], b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
  { name: "word-boundary", html: page(["Amber10 first anchor", a[1]], [b[0], b[1]]), flows: flows(["Amber1 first anchor", a[1]], b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
  { name: "symbols", html: page(["C and Python skills", a[1]], [b[0], b[1]]), flows: flows(["C++ and Python skills", a[1]], b.slice(0, 2)), statuses: ["indeterminate", "pass"] },
];

async function main() {
  const output = process.argv[2];
  if (!output) throw new Error("Pass a scratch output directory for the synthetic PDFs and page images.");
  mkdirSync(output, { recursive: true });
  await withChromium("A4", undefined, async (session) => {
    for (const item of cases) {
      const printed = await session.print(`<!doctype html><style>${css}</style>${item.html}`);
      const pdf = await readPdf(printed.pdf);
      const results = flowOrder(pdf, item.flows);
      writeFileSync(join(output, `${item.name}.pdf`), printed.pdf);
      (await pdfToImages(printed.pdf)).forEach((image, index) => writeFileSync(join(output, `${item.name}-${index + 1}.png`), image.png));
      console.log(JSON.stringify({ name: item.name, pageCount: pdf.pageCount, results }));
      assert.deepEqual(results.map((result) => result.status), item.statuses, item.name);
    }
  });
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
