import { mkdirSync, writeFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { renderResumePdf, type ResumeTemplateId } from "../src/lib/resume/pdf-renderer";

// Prints the pictures in the Resume Lab style picker with the real printer, so they show what a person gets. The person is invented.
//   npm run samples:styles
const profile = {
  name: "Robin Calloway", email: "robin@example.com", phone: "0400 000 000", website: "robin.example.com",
  major: "Bachelor of Business", school: "Example University", studyPeriod: "2012 - 2015", languages: "English, Vietnamese",
  profileSummary: "Operations coordinator with nine years in freight and community health. Plans rosters, runs suppliers and keeps the figures people rely on.",
  skills: "Rostering, Supplier management, Excel, SQL, Budget tracking, Staff training, Safety reporting",
  experiences: [
    { companyName: "Harbour Example Freight", role: "Operations Coordinator", timeFrom: "2020", timeTo: "Now", description: "- Plan weekly rosters for 45 drivers across three depots\n- Moved supplier orders from paper to one shared system\n- Report delivery times to the depot managers each month\n- Train new coordinators in booking and safety checks" },
    { companyName: "Example Community Health", role: "Office Administrator", timeFrom: "2016", timeTo: "2020", description: "- Booked appointments for a team of 12 clinicians\n- Tracked the office budget and paid suppliers\n- Wrote the guide new staff use in their first week" },
  ],
  projects: [{ name: "Depot Dashboard", summary: "A weekly view of late deliveries", description: "- Built a spreadsheet and SQL report that shows late deliveries by route\n- Used by the three depot managers" }],
};

void (async () => {
  mkdirSync("public/styles", { recursive: true });
  for (const template of ["style1", "style2", "style3", "style4", "style5"] as ResumeTemplateId[]) {
    const { bytes } = await renderResumePdf({ template, profile, request: { selectedExperiences: [0, 1], selectedProjects: [0] } });
    // Resume Lab uses the Times font that every PDF viewer supplies, so it has to be supplied here too.
    const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/", verbosity: 0 }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 800 / page.getViewport({ scale: 1 }).width });
    const canvas = createCanvas(800, Math.round(viewport.height));
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context as never, viewport, canvas: canvas as never } as never).promise;
    writeFileSync(`public/styles/${template}.webp`, canvas.toBuffer("image/webp", 82));
  }
})();
