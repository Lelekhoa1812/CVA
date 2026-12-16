import assert from "node:assert/strict";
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

runSuite("pdf text", [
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
      for (const [text, label] of [["负责后端系统开发", "Chinese"], ["مهندس برمجيات", "Arabic"], ["Shipped it \u{1F680}", "emoji"]] as const) {
        await assert.rejects(renderResumePdf({ template: "style1", profile: profile(text), request }), (error: unknown) => error instanceof PdfTextError && error.scripts.join().includes(label), label);
      }
    },
  },
]);
