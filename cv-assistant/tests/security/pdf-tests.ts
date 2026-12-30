import assert from "node:assert/strict";
import { PDFPage } from "pdf-lib";
import { readPdf } from "../../src/lib/documents/pdf-read";
import { renderWithCompressionFallback } from "../../src/lib/resume/cover-letter-pdf";
import { renderResumePdf, type ResumePdfProfile } from "../../src/lib/resume/pdf-renderer";
import { cleanPdfText, isStandardFontSafe, PdfTextError } from "../../src/lib/resume/pdf-text";
import { runSuite } from "./harness";

for (let i = 1; i <= 9; i++) delete process.env[`NVIDIA_NIM_API_KEY_${i}`]; // no model is called in this suite

const profile = (description: string, name = "Test Person"): ResumePdfProfile => ({
  name,
  email: "t@example.com",
  experiences: [{ companyName: "Acme", role: "Engineer", timeFrom: "2020", timeTo: "2023", description }],
  projects: [],
} as ResumePdfProfile);
const request = { selectedProjects: [], selectedExperiences: [0] };

/** Every string the cover letter printer draws, with where it put it. */
async function letter(company: string, paragraphs: string[]) {
  const drawn: { page: PDFPage; text: string; x: number; y: number }[] = [];
  const { drawText } = PDFPage.prototype;
  PDFPage.prototype.drawText = function (text, options) { drawn.push({ page: this, text, x: options!.x!, y: options!.y! }); return drawText.call(this, text, options); };
  try {
    const contactDetails = { name: "Test Person", letterheadLines: ["t@example.com"] } as Parameters<typeof renderWithCompressionFallback>[0]["contactDetails"];
    const { bytes } = await renderWithCompressionFallback({ coverLetter: paragraphs.join("\n\n"), company, contactDetails, paragraphs, formattedDate: "29 December 2026" });
    return { drawn, pages: (await readPdf(bytes)).pages };
  } finally {
    PDFPage.prototype.drawText = drawText;
  }
}

runSuite("pdf text", [
  {
    name: "a cover letter paragraph longer than a page flows onto the next pages and nothing is drawn off them",
    run: async () => {
      const long = Array.from({ length: 140 }, (_, i) => `Sentence ${i + 1} describes work on the settlement service in careful detail.`).join(" ");
      for (const paragraph of [long, long.replace(/detail\. /g, "detail.\n")]) {
        const { drawn, pages } = await letter("Acme", [paragraph]);
        assert.ok(drawn.every((item) => item.y >= 18), `lowest ${Math.min(...drawn.map((item) => item.y))}`);
        assert.ok(pages[0].text.includes("Sentence"), "page one carries the start of the letter");
        assert.match(pages.map((page) => page.text).join(" ").replace(/\s+/g, " "), /Sentence 140 describes/);
      }
    },
  },
  {
    name: "a very long company name stays inside the header panel, above the letter",
    run: async () => {
      const { drawn } = await letter(`${"Regional Health and Community Services Cooperative ".repeat(4)}Limited`, ["Dear Hiring Team,"]);
      const lastOfName = drawn.filter((item) => item.text.includes("Limited")).at(-1)!;
      const greeting = drawn.find((item) => item.text === "Dear Hiring Team,")!;
      assert.ok(lastOfName.y - greeting.y >= 14, `company ends at ${lastOfName.y}, letter starts at ${greeting.y}`);
    },
  },
  {
    name: "cleanPdfText strips C1 controls, zero-width characters and bidi marks but keeps accents",
    run: () => {
      assert.equal(cleanPdfText("a\u0085b\u0080c​d‮e﻿f"), "abcdef");
      assert.equal(cleanPdfText("Nguyễn Văn Á"), "Nguyễn Văn Á");
      assert.equal(isStandardFontSafe("café \u0085"), true);
      assert.equal(isStandardFontSafe("Nguyễn"), false);
    },
  },
  {
    name: "a resume containing C1 control characters renders instead of throwing",
    run: async () => {
      const result = await renderResumePdf({ template: "style1", profile: profile("Built things\u0085 that scaled\u0080 well."), request });
      assert.ok(result.bytes.length > 500);
    },
  },
  {
    name: "Vietnamese text renders with the bundled font",
    run: async () => {
      const result = await renderResumePdf({ template: "style2", profile: profile("Xây dựng hệ thống phân tán cho ngân hàng.", "Nguyễn Văn An"), request });
      assert.ok(result.bytes.length > 500);
      assert.equal(result.telemetry.usingTimes, false);
    },
  },
  {
    name: "scripts the font cannot draw are refused with a named error, not drawn as boxes",
    run: async () => {
      for (const [text, label] of [["مهندس برمجيات", "Arabic"], ["สวัสดีครับ", "Thai"]] as const) {
        await assert.rejects(renderResumePdf({ template: "style1", profile: profile(text), request }), (error: unknown) => error instanceof PdfTextError && error.scripts.join().includes(label), label);
      }
    },
  },
  {
    name: "Chinese and emoji render with the bundled subsets instead of being refused",
    run: async () => {
      const result = await renderResumePdf({ template: "style1", profile: profile("负责后端系统开发 Shipped it \u{1F680}"), request });
      assert.ok(result.bytes.length > 500);
      assert.equal(result.telemetry.usingTimes, false);
    },
  },
]);
