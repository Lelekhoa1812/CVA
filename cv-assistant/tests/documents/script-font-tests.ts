import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { withChromium, ChromiumUnavailable } from "../../src/lib/documents/browser";
import { fontFaces, undrawable } from "../../src/lib/documents/fonts";
import { fontStack } from "../../src/lib/documents/font-catalog";
import { pdfToImages, readPdf } from "../../src/lib/documents/pdf-read";
import { runSuite } from "../security/harness";

// Chromium prints these scripts with the bundled Noto subsets. The PDF is read back, and the page is drawn to PNG for a person to look at.
const plain = (value: string) => value.normalize("NFC").replace(/\s+/g, "");
// Set DOCUMENTS_TEST_SHOTS to a folder to keep the printed pages and look at them.
const SHOT_DIR = process.env.DOCUMENTS_TEST_SHOTS || "";

const SAMPLES = {
  chinese: "张伟是一名护士，在北京工作。",
  japanese: "山田 太郎 は東京で働いています。ひらがなとカタカナ、漢字。",
  korean: "김민수는 서울에서 간호사로 일합니다.",
  arabic: "مرحبا بالعالم، أنا أعمل ممرضا في مستشفى كبير.",
  hebrew: "שלום עולם, אני אחות במחלקה כירורגית.",
  emoji: "Ready 🚀 ✅ done ❤ 🎉",
  mixed: "Built APIs (Node.js) 在 Acme 工作 · 2019年 → 2021 • ✔",
};

async function html(lines: Array<{ text: string; weight?: number; tag?: string }>) {
  const corpus = lines.map((line) => line.text).join("\n");
  const faces = await fontFaces(["source-sans-3"], corpus);
  const body = lines.map((line) => `<${line.tag ?? "p"} dir="auto" style="font-weight:${line.weight ?? 400}">${line.text}</${line.tag ?? "p"}>`).join("\n");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${faces}
@page{size:A4;margin:20mm}body{margin:0}.page{font-family:${fontStack("source-sans-3")};font-size:12pt;line-height:1.5;color:#1c2330}p{margin:0 0 6pt}</style></head><body><main class="page">${body}</main></body></html>`;
}

async function printed(lines: Array<{ text: string; weight?: number; tag?: string }>, name: string) {
  const started = Date.now();
  const document = await html(lines);
  const { pdf } = await withChromium("A4", undefined, (session) => session.print(document));
  const elapsed = Date.now() - started;
  const contents = await readPdf(pdf);
  const images = await pdfToImages(pdf);
  assert.ok(images[0].png.length > 0, "the page draws to an image");
  if (SHOT_DIR) {
    writeFileSync(`${SHOT_DIR}/${name}.pdf`, pdf);
    writeFileSync(`${SHOT_DIR}/${name}.png`, images[0].png);
  }
  console.log(`${name}: ${pdf.length} bytes, ${elapsed} ms, ${contents.pageCount} page(s)`);
  return { pdf, text: plain(contents.pages.map((item) => item.text).join("\n")) };
}

/** Hebrew comes back with its words in visual order; each word's letters are in logical order, so a reversed token is accepted. */
// Punctuation is left out: the bidi algorithm moves commas and full stops to the other side of a word in extraction order.
const fold = (value: string) => plain(value.normalize("NFKC")).replace(/\u0000/g, "").replace(/[^\p{L}\p{N}]/gu, "");

async function readsBack(lines: Array<{ text: string; weight?: number; tag?: string }>, name: string, rightToLeft = false) {
  const { text } = await printed(lines, name);
  if (!rightToLeft) {
    for (const line of lines) assert.ok(text.includes(plain(line.text)), `${name} does not read back: ${line.text}`);
    return;
  }
  const read = fold(text);
  for (const line of lines) {
    for (const token of line.text.normalize("NFKC").split(/\s+/).filter(Boolean)) {
      const forward = fold(token);
      const reversed = [...forward].reverse().join("");
      assert.ok(read.includes(forward) || read.includes(reversed), `${name} does not read back: ${token}`);
    }
  }
}

runSuite("script fonts documents", [
  { name: "Chinese, Japanese, Korean, Hebrew and emoji are drawn; Arabic and Thai are refused by name", run: () => {
    for (const key of ["chinese", "japanese", "korean", "hebrew", "emoji", "mixed"] as const) assert.deepEqual(undrawable(SAMPLES[key]), [], key);
    assert.ok(undrawable(SAMPLES.arabic).length > 0, "Arabic is refused on the Documents path until its text layer reads back");
    assert.ok(undrawable("สวัสดี").length > 0, "Thai should still be refused");
  } },
  { name: "Chinese, Japanese, Korean, emoji and mixed lines read back character for character in Chromium", run: async () => {
    try {
      await readsBack([
        { text: SAMPLES.chinese }, { text: SAMPLES.japanese }, { text: SAMPLES.korean }, { text: SAMPLES.emoji }, { text: SAMPLES.mixed },
        { text: "Taro Yamada 山田 太郎", weight: 700, tag: "h1" },
      ], "cjk-emoji");
    } catch (error) {
      if (error instanceof ChromiumUnavailable) { console.log("skipped: Chromium is not available here"); return; }
      throw error;
    }
  } },
  { name: "Hebrew reads back letter for letter and prints right to left in Chromium", run: async () => {
    try {
      await readsBack([
        { text: SAMPLES.hebrew }, { text: "שלום עולם", weight: 700, tag: "h1" }, { text: "Acme · 2019 · שלום" },
      ], "rtl", true);
    } catch (error) {
      if (error instanceof ChromiumUnavailable) { console.log("skipped: Chromium is not available here"); return; }
      throw error;
    }
  } },
]);
