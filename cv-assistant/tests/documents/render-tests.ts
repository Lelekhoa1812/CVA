import { PDFDocument, PDFName } from "pdf-lib";
import assert from "node:assert/strict";
import http from "node:http";
import { applyWants, startingDesign } from "../../src/lib/documents/agent";
import { blocksFor } from "../../src/lib/documents/bind";
import { completeLayout, readLayout } from "../../src/lib/documents/layout";
import { withChromium, ChromiumUnavailable } from "../../src/lib/documents/browser";
import { checkLayout, checkText } from "../../src/lib/documents/checks";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { trimContent } from "../../src/lib/documents/content";
import { readPdf } from "../../src/lib/documents/pdf-read";
import { renderDesigned, UndrawableText } from "../../src/lib/documents/render";
import { renderBasic } from "../../src/lib/documents/basic-pdf";
import { FONT_IDS } from "../../src/lib/documents/font-catalog";
import { SEEDS, seedDesign } from "../../src/lib/documents/templates";
import type { Design } from "../../src/lib/documents/types";
import { LINH, LONG, MARCUS, PRIYA } from "./people";
import { sampleLetter } from "./sample-letter";
import { runSuite } from "./harness";

const people = [PRIYA, MARCUS, LINH].map((person) => buildSnapshot(person));
const [priya] = people;
const resume = verbatimContent("resume", priya);
const flat = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
const problems = (result: { checks: { issues: Array<{ blocking: boolean; message: string }> } }) => result.checks.issues.filter((issue) => issue.blocking).map((issue) => issue.message);

void runSuite("rendering", [
  { name: "a long name, email and unbroken word stay inside every template", run: async () => {
    const facts = buildSnapshot({
      ...PRIYA, name: "Alexandria Konstantinopoulou-Vanderschueren Wetherington",
      email: "alexandria.konstantinopoulou.vanderschueren.wetherington@department.regional-health.example.org",
      experiences: [{ ...PRIYA.experiences[0], description: `- Kept the ${"Supercalifragilisticexpialidocious".repeat(5)} register.` }],
    });
    for (const seed of SEEDS) for (const content of [verbatimContent("resume", facts), sampleLetter(facts)]) {
      const { checks } = await renderDesigned({ design: seedDesign(seed.id), content, facts, maxPages: null });
      assert.deepEqual(checks.issues.filter((issue) => issue.code === "overflow" || issue.code === "overlap").map((issue) => issue.message), [], `${seed.id} ${content.kind}`);
    }
  } },
  { name: "every design passes every check for three people and a letter", run: async () => {
    for (const seed of SEEDS) {
      for (const facts of people) {
        const result = await renderDesigned({ design: seedDesign(seed.id), content: verbatimContent("resume", facts), facts, maxPages: null });
        assert.deepEqual(problems(result), [], `${seed.id} ${facts.name}`);
        assert.ok(result.checks.bodySizePt >= 9.5);
      }
      const letter = await renderDesigned({ design: seedDesign(seed.id), content: sampleLetter(priya), facts: priya, maxPages: null });
      assert.deepEqual(problems(letter), [], `${seed.id} letter`);
      assert.equal(letter.checks.pageCount, 1);
    }
  } },
  { name: "a very long name prints in every design", run: async () => {
    const facts = buildSnapshot({ ...PRIYA, name: "Wilhelmina Alexandra Constantinopoulos-Featherstonehaugh Vandenberghe-Montgomery" });
    for (const seed of SEEDS) assert.deepEqual(problems(await renderDesigned({ design: seedDesign(seed.id), content: verbatimContent("resume", facts), facts, maxPages: null })), [], seed.id);
  } },
  { name: "the saved PDF reads back as whole words in the printed order", run: async () => {
    const { pdf, images } = await renderDesigned({ design: seedDesign("folio"), content: resume, facts: priya, maxPages: 1 });
    const contents = await readPdf(pdf);
    const text = flat(contents.pages.map((page) => page.text).join("\n"));
    let at = -1;
    for (const value of [priya.name, "Senior Software Engineer", "Harbourline Payments", "cutting the nightly run from 95 minutes to 12 minutes", "Freightwise", "A$14,000", "Tidewatch", priya.education[0].school]) { const next = text.indexOf(flat(value), at + 1); assert.ok(next > at, value); at = next; }
    assert.equal(images.length, contents.pageCount);
    assert.equal(images[0].width, 1240);
  } },
  { name: "every font survives the round trip for body and headings", run: async () => {
    const tricky = structuredClone(resume);
    tricky.experience[0].bullets[0].text = "Office filing, affluent fjord traffic, difficult waffle AVATAR To Ty.";
    for (const id of FONT_IDS) {
      const base = seedDesign("harbour");
      const result = await renderDesigned({ design: { ...base, params: { ...base.params, bodyFont: id, headingFont: id } }, content: tricky, facts: priya, maxPages: null });
      assert.deepEqual(problems(result), [], id);
      assert.match(flat((await readPdf(result.pdf)).pages[0].text), /office filing, affluent fjord traffic, difficult waffle avatar to ty\./, id);
    }
  } },
  { name: "a one page limit is met by tightening, and never below 9.5 pt", run: async () => {
    const result = await renderDesigned({ design: seedDesign("boardroom"), content: resume, facts: priya, maxPages: 1 });
    assert.equal(result.checks.pageCount, 1);
    assert.ok(result.checks.passed && result.checks.bodySizePt >= 9.5);
  } },
  { name: "too much for one page is reported, and whole lines come out until it fits", run: async () => {
    const facts = buildSnapshot(LONG);
    let content = verbatimContent("resume", facts);
    let result = await renderDesigned({ design: seedDesign("brief"), content, facts, maxPages: 1 });
    assert.equal(result.checks.passed, false);
    for (let i = 0; i < 4 && !result.checks.passed; i += 1) {
      const over = result.checks.issues.find((issue) => issue.code === "page_count")!.over!;
      content = trimContent(content, facts, Math.min(0.7, (over * 1.08) / (1 + over) + 0.02));
      result = await renderDesigned({ design: seedDesign("brief"), content, facts, maxPages: 1 });
    }
    assert.deepEqual(problems(result), []);
    assert.equal(result.checks.pageCount, 1);
    assert.ok(result.checks.lastPageFill > 0.7, "not cut far more than needed");
  } },
  { name: "US Letter and two columns", run: async () => {
    const result = await renderDesigned({ design: applyWants(seedDesign("ledger"), { page: "Letter", columns: 2 }), content: resume, facts: priya, maxPages: null });
    assert.deepEqual(problems(result), []);
    assert.equal(Math.round((await readPdf(result.pdf)).pages[0].width), 612);
  } },
  { name: "a two-column resume that runs over a page keeps unique lines in order on each page", run: async () => {
    const facts = buildSnapshot(LONG);
    const result = await renderDesigned({ design: applyWants(seedDesign("ledger"), { columns: 2 }), content: verbatimContent("resume", facts), facts, maxPages: null });
    assert.ok(result.checks.pageCount > 1);
    assert.deepEqual(problems(result), []);
    assert.equal(result.checks.issues.filter((issue) => issue.code === "reading_order").length, 0);
  } },
  { name: "side by side text read out of order is caught, and a page-at-a-time reading is kept", run: async () => {
    const expected = [{ text: "Alpha", role: "wording" as const }, { text: "Beta", role: "wording" as const }, { text: "Gamma", role: "wording" as const }];
    const page = (text: string) => ({ width: 595, height: 842, text, lines: [] });
    const across = { pageCount: 2, pages: [page("Alpha Gamma"), page("Beta")] };
    assert.deepEqual(checkText(expected, across, 2).map((issue) => issue.code), []);
    assert.ok(checkText(expected, across, 1).some((issue) => issue.code === "reading_order" && issue.blocking));
    const scrambled = { pageCount: 2, pages: [page("Gamma Alpha"), page("Beta")] };
    assert.ok(checkText(expected, scrambled, 2).some((issue) => issue.code === "reading_order" && issue.blocking));
  } },
  { name: "a word too long for a line may wrap, while a short one split in two is still reported", run: () => {
    const long = "Q".repeat(120);
    const pdf = (text: string) => ({ pageCount: 1, pages: [{ width: 595, height: 842, text, lines: [] }] });
    const wrapped = pdf(`${long.slice(0, 70)}\n${long.slice(70)}`);
    assert.deepEqual(checkText([{ text: long, role: "name" }], wrapped, 1), []);
    assert.ok(checkText([{ text: "Kubernetes", role: "name" }], pdf("Kube\nrnetes"), 1).some((issue) => issue.code === "missing_text" && issue.blocking));
    assert.ok(checkText([{ text: long, role: "name" }], pdf(long.slice(0, 70)), 1).some((issue) => issue.code === "missing_text"), "a cut word is still missing");
  } },
  { name: "bold plans print cleanly: panels, bands, artwork, timelines, cards and chips, on A4 and Letter", run: async () => {
    const make = (value: object) => { const base = startingDesign("resume", "ledger"); return { ...base, layout: completeLayout(readLayout(value).layout!, "resume", blocksFor(resume, priya)) }; };
    const plans = [
      make({ rows: [{ columns: [{ width: 64, fill: "accent", text: "white", blocks: [{ type: "contact", style: "stack", icons: true }, { type: "skills", style: "chips" }] }, { blocks: ["name", "headline", "summary", { type: "experience", style: "timeline", dates: "margin" }] }] }], headings: { icons: true } }),
      make({ rows: [{ fill: "accent", fill2: "#0aa5c0", slant: 14, text: "white", blocks: [{ type: "name", size: 40 }, "headline", "contact"] }, { columns: [{ blocks: ["experience"] }, { width: 50, blocks: ["skills", "education"] }] }] }),
      make({ rows: [{ gap: 2, columns: [{ width: 64, fill: "accent", text: "white", blocks: ["contact", "skills"] }, { blocks: ["name", "experience"] }] }] }),
      make({ margins: { left: 55, right: 20 }, rows: [{ blocks: [{ type: "name", fit: true, caps: true }, { type: "experience", style: "cards" }] }], shapes: [{ kind: "circle", colour: "accent", x: -20, y: -20, w: 60, h: 60 }, { kind: "stripes", colour: "second", x: 0, y: 200, w: 40, h: 60, on: "all" }] }),
      make({ rows: [{ blocks: [{ type: "name", before: "> ", after: "_" }, "contact"] }, { columns: [{ blocks: ["experience"] }, { width: 54, blocks: ["skills", "education"] }] }, { foot: true, line: "above", columns: [{ blocks: [] }, { width: 60, blocks: [{ type: "note", text: "Sheet 01" }] }] }], headings: { before: "[", after: "]", also: "pl", caps: true }, shapes: [{ kind: "grid", colour: "#d5dbe0", x: 0, y: 0, w: 210, h: 297, on: "all" }] }),
    ];
    for (const [i, design] of plans.entries()) for (const page of ["A4", "Letter"] as const) assert.deepEqual(problems(await renderDesigned({ design: { ...design, page }, content: resume, facts: priya, maxPages: null })), [], `plan ${i} on ${page}`);
  } },
  { name: "text keeps clear of a filled panel even when the plan asks for no gap", run: async () => {
    const base = startingDesign("resume", "ledger");
    const layout = completeLayout(readLayout({ rows: [{ gap: 2, columns: [{ width: 64, fill: "accent", blocks: ["contact", "skills"] }, { blocks: ["name", "experience"] }] }] }).layout!, "resume", blocksFor(resume, priya));
    const page = (await readPdf((await renderDesigned({ design: { ...base, layout }, content: resume, facts: priya, maxPages: null })).pdf)).pages[0];
    const name = page.lines.find((item) => priya.name.startsWith(item.text.trim().split(" ")[0]))!;
    assert.ok(name.x / 72 * 25.4 >= 71.5, `${name.x}`);
  } },
  { name: "text over a shape it cannot be read on, and stripes under text, are refused", run: async () => {
    const codes = async (shapes: object[]) => { const base = startingDesign("resume", "ledger"); const layout = completeLayout(readLayout({ rows: [{ blocks: ["name", "contact", "summary", "experience"] }], shapes }).layout!, "resume", blocksFor(resume, priya)); return (await renderDesigned({ design: { ...base, layout }, content: resume, facts: priya, maxPages: null })).checks.issues.filter((issue) => issue.blocking).map((issue) => issue.code); };
    assert.ok((await codes([{ kind: "rect", colour: "#0000ff", x: 0, y: 60, w: 60, h: 60 }])).includes("contrast"), "black on part of a line");
    assert.ok((await codes([{ kind: "stripes", colour: "#cccccc", x: 10, y: 60, w: 80, h: 80, rotate: 20 }])).includes("crossing"));
    assert.deepEqual(await codes([{ kind: "stripes", colour: "accent", from: "bottom-right", x: 0, y: 0, w: 40, h: 10 }]), []);
  } },
  { name: "a large hole beside a tall column is noticed, and space at the end is not", run: async () => {
    const make = async (value: object) => { const base = startingDesign("resume", "ledger"); const { checks } = await renderDesigned({ design: { ...base, layout: completeLayout(readLayout(value).layout!, "resume", blocksFor(resume, priya)) }, content: resume, facts: priya, maxPages: null }); return checks.issues.filter((issue) => issue.code === "hole").length; };
    const list = { type: "skills", style: "list" };
    assert.equal(await make({ rows: [{ blocks: ["name"] }, { columns: [{ blocks: ["summary"] }, { width: 50, blocks: [list, "education", "languages"] }] }, { blocks: ["experience", "projects"] }] }), 1);
    assert.equal(await make({ rows: [{ blocks: ["name"] }, { columns: [{ blocks: ["summary", "experience", "projects"] }, { width: 50, blocks: [list, "education", "languages"] }] }] }), 0);
  } },
  { name: "the file says whose document it is and keeps its text, tags and language", run: async () => {
    const { pdf } = await renderDesigned({ design: startingDesign("resume", "ledger"), content: resume, facts: priya, maxPages: null });
    const file = await PDFDocument.load(pdf, { updateMetadata: false });
    assert.equal(file.getAuthor(), priya.name);
    assert.equal(file.getSubject(), "Resume");
    assert.ok(file.getTitle()?.includes(priya.name));
    assert.ok(file.catalog.get(PDFName.of("StructTreeRoot")) && file.catalog.get(PDFName.of("Lang")));
    assert.ok((await readPdf(pdf)).pages[0].lines.some((line) => line.text.includes(priya.name.split(" ")[0])));
  } },
  { name: "bad styling is caught by measurement", run: async () => {
    const make = async (css: string, params: Partial<Design["params"]> = {}) => { const base = seedDesign("harbour"); const result = await renderDesigned({ design: { ...base, css, params: { ...base.params, ...params } }, content: resume, facts: priya, maxPages: null }); return result.checks.issues.filter((issue) => issue.blocking).map((issue) => issue.code); };
    assert.ok((await make(".bullets li{font-size:.8em}")).includes("small_body"));
    assert.ok((await make(".title{color:#e8e8e8}")).includes("contrast"));
    assert.ok((await make(".bullets li{white-space:nowrap;font-size:1.4em}")).includes("overflow"));
    assert.ok((await make(".dates{letter-spacing:.3em}")).includes("letter_spacing"));
    assert.ok((await make(`.name::after{content:"CEO of Google"}`)).includes("added_text"));
    assert.ok((await make(".org{position:relative}")).includes("reading_order"), "why positioned text is not allowed");
    assert.ok((await make(".bullets li{line-height:.4}")).includes("overlap"));
  } },
  { name: "hidden and white text is caught", run: async () => {
    await withChromium("A4", undefined, async (session) => {
      const { pdf, measure } = await session.print(`<main class="page"><p data-role="wording" style="color:#fff">Secret words here</p><p data-role="wording" style="display:none">Gone</p></main>`);
      const issues = [...checkLayout(await measure()).issues, ...checkText([{ text: "Secret words here", role: "wording" }, { text: "Gone", role: "wording" }], await readPdf(pdf), 1)].map((issue) => issue.code);
      for (const code of ["contrast", "hidden_text", "missing_text"]) assert.ok(issues.includes(code as never), code);
    });
  } },
  { name: "the renderer makes no request and runs no script, even with raw hostile HTML", run: async () => {
    let hits = 0;
    const server = http.createServer((_, response) => { hits += 1; response.end("x"); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      await withChromium("A4", undefined, async (session) => {
        const { pdf } = await session.print(`<style>@import "${url}/a.css";body{background:url(${url}/b.png)}@font-face{font-family:q;src:url(${url}/f.woff2)}p{font-family:q}</style><link rel=stylesheet href="${url}/c.css"><img src="${url}/d.png"><iframe src="${url}/e"></iframe><object data="${url}/g"></object><script>document.body.innerHTML="HACKED";fetch("${url}/h")</script><p>Safe text</p>`);
        const text = (await readPdf(pdf)).pages.map((page) => page.text).join("");
        assert.match(text, /Safe text/);
        assert.doesNotMatch(text, /HACKED/);
      });
      assert.equal(hits, 0);
    } finally { server.close(); }
  } },
  { name: "letters no font can draw are refused by name", run: async () => {
    const facts = buildSnapshot({ ...PRIYA, name: "สวัสดี ทานากะ" });
    await assert.rejects(renderDesigned({ design: seedDesign("harbour"), content: verbatimContent("resume", facts), facts, maxPages: null }), UndrawableText);
    const greek = buildSnapshot({ ...PRIYA, name: "Ελένη Παππά" });
    assert.deepEqual(problems(await renderDesigned({ design: seedDesign("harbour"), content: verbatimContent("resume", greek), facts: greek, maxPages: null })), []);
  } },
  { name: "the basic layout says what it left out and keeps a long word on the page", run: async () => {
    const long = buildSnapshot({ ...LONG, experiences: Array.from({ length: 14 }, (_, i) => ({ ...LONG.experiences[0], companyName: `Employer ${i + 1}`, role: `Post ${i + 1}` })) });
    const resumeResult = await renderBasic({ design: seedDesign("harbour"), content: verbatimContent("resume", long), facts: long });
    assert.ok(resumeResult.checks.issues.some((issue) => issue.code === "cut" && !issue.blocking && /did not fit|trimmed/.test(issue.message)), JSON.stringify(resumeResult.checks.issues));
    const letter = sampleLetter(priya);
    const word = "Supercalifragilisticexpialidocious".repeat(5);
    letter.letter!.paragraphs[0].text = `I kept the ${word} register.`;
    const { pdf } = await renderBasic({ design: seedDesign("harbour"), content: letter, facts: priya });
    const lines = (await readPdf(pdf)).pages.flatMap((page) => page.text.split("\n"));
    assert.ok(!lines.some((line) => line.includes(word)), "the word is wider than the page, so it must break");
    assert.ok(flat(lines.join("")).replace(/\s/g, "").includes(word.toLowerCase()));
  } },
  { name: "the basic layout prints the chosen languages and the written headline", run: async () => {
    const content = { ...verbatimContent("resume", priya), headline: "Payments Platform Engineer", languages: ["English"] };
    const { pdf, checks } = await renderBasic({ design: seedDesign("harbour"), content, facts: priya });
    const text = flat((await readPdf(pdf)).pages.map((page) => page.text).join(" "));
    assert.ok(text.includes("english") && !text.includes("tamil"), text);
    assert.ok(text.indexOf("payments platform engineer") > text.indexOf("priya raman") && text.indexOf("payments platform engineer") < text.indexOf("priya.raman@"), text);
    assert.deepEqual(checks.issues, []);
    const off = await renderBasic({ design: seedDesign("harbour"), content: { ...content, showHeadline: false }, facts: priya });
    assert.ok(!flat((await readPdf(off.pdf)).pages[0].text).includes("payments platform engineer"));
    const unchanged = await renderBasic({ design: seedDesign("harbour"), content: verbatimContent("resume", priya), facts: priya });
    assert.deepEqual(unchanged.checks.issues, []);
  } },
  { name: "the basic letter prints the same contacts as the designed one, and none that are hidden", run: async () => {
    const read = async (hiddenContacts: Array<"linkedin">) => flat((await readPdf((await renderBasic({ design: seedDesign("harbour"), content: { ...sampleLetter(priya), hiddenContacts }, facts: priya })).pdf)).pages.map((page) => page.text).join(" "));
    const all = await read([]);
    for (const value of [priya.email, priya.phone, "linkedin.com/in/priya-raman-example", "priyaraman.example.com"]) assert.ok(all.includes(value.toLowerCase()), `${value}: ${all.slice(0, 200)}`);
    assert.ok(!(await read(["linkedin"])).includes("linkedin.com"));
  } },
  { name: "the basic layout prints on the chosen paper, and every page is that size", run: async () => {
    const long = buildSnapshot({ ...LONG, experiences: Array.from({ length: 9 }, (_, i) => ({ ...LONG.experiences[0], companyName: `Employer ${i + 1}` })) });
    for (const [page, width, height] of [["Letter", 612, 792], ["A4", 595, 842]] as const) {
      const design = { ...seedDesign("harbour"), page };
      const { pdf } = await renderBasic({ design, content: verbatimContent("resume", long), facts: long });
      const pages = (await PDFDocument.load(pdf)).getPages();
      assert.ok(pages.length > 1);
      assert.deepEqual(pages.map((item) => [Math.round(item.getWidth()), Math.round(item.getHeight())]), pages.map(() => [width, height]), page);
    }
  } },
  { name: "without Chromium the basic layout still makes a resume and a letter", run: async () => {
    process.env.DOCUMENTS_CHROMIUM = "off";
    try {
      await assert.rejects(renderDesigned({ design: seedDesign("harbour"), content: resume, facts: priya, maxPages: null }), ChromiumUnavailable);
      for (const content of [resume, sampleLetter(priya)]) {
        const result = await renderBasic({ design: seedDesign("harbour"), content, facts: priya });
        const text = flat((await readPdf(result.pdf)).pages.map((page) => page.text).join("\n"));
        assert.equal(result.engine, "basic");
        for (const value of [priya.name, "Harbourline Payments", "TypeScript"]) assert.ok(text.replace(/\s/g, "").includes(flat(value).replace(/\s/g, "")), value);
        assert.ok(result.pdf.length < 2_500_000);
      }
    } finally { delete process.env.DOCUMENTS_CHROMIUM; }
  } },
]);
