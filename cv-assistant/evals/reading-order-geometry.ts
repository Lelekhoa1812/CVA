import { withChromium } from "../src/lib/documents/browser";
import { readPdf } from "../src/lib/documents/pdf-read";

// Geometry exploration only: the raw CSS controls are not all accepted as CVA layouts.
const base = "@page{size:A4;margin:15mm}body{font:12pt sans-serif}.page{break-after:page}.page:last-child{break-after:auto}";
const a = "Amber dispatch planning";
const b = "Boreal inventory reporting";
const c = "Cobalt customer service";
const cases = [
  { name: "ordinary", html: `<section class="page"><div>${a}</div><div>${b}</div></section><section>${c}</section>`, css: "" },
  { name: "repositioned-grid", html: `<section class="page grid"><div class="first">${a}</div><div class="second">${b}</div></section><section>${c}</section>`, css: ".grid{display:grid;grid-template-columns:1fr 1fr}.first{grid-column:2}.second{grid-column:1;grid-row:1}" },
  { name: "vertical-flex", html: `<section class="page stack"><div>${a}</div><div>${b}</div></section><section>${c}</section>`, css: ".stack{display:flex;flex-direction:column}" },
  { name: "parent-grid", html: `<div class="page grid"><section><div>${a}</div><div>${b}</div></section><aside>Side qualifications</aside></div><section>${c}</section>`, css: ".grid{display:grid;grid-template-columns:2fr 1fr}" },
  { name: "internal-columns", html: `<section class="page cols">${Array.from({ length: 10 }, (_, i) => `<p>Record ${i + 1} ${a} and ${b}</p>`).join("")}</section><section>${c}</section>`, css: ".cols{columns:2;column-gap:20px}" },
];

async function main() {
  await withChromium("A4", undefined, async (session) => {
    for (const item of cases) {
      const pdf = await readPdf((await session.print(`<!doctype html><style>${base}${item.css}</style>${item.html}`)).pdf);
      if (pdf.pageCount < 2) throw new Error(`${item.name}: expected multiple pages`);
      const lines = pdf.pages[0].lines.map((line) => ({ text: line.text, x: Math.round(line.x), y: Math.round(line.y) }));
      const records = lines.filter((line) => /^Record \d+/.test(line.text));
      const label = (line: { text: string }) => line.text.match(/^Record \d+/)?.[0] ?? line.text;
      console.log(JSON.stringify({ name: item.name, pageCount: pdf.pageCount, lines, ...(records.length ? { pdfOrder: records.map(label), topThenLeft: [...records].sort((left, right) => left.y - right.y || left.x - right.x).map(label) } : {}) }));
    }
  });
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
