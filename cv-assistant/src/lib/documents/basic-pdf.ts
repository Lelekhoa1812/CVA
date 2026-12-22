import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import { embedNotoSansFonts } from "@/app/api/resume/embed-noto-sans-fonts";
import { cleanPdfText } from "@/lib/resume/pdf-text";
import { renderResumePdf } from "@/lib/resume/pdf-renderer";
import { PAGE_MM } from "./bind";
import { lastPageFill } from "./checks";
import { readPdf } from "./pdf-read";
import type { ContentDoc, Design, FactSnapshot } from "./types";
import type { Rendered } from "./render";

// The plan B for when Chromium cannot start: the app's older resume renderer, and a plain letter. The wording is the same; the design is not.

export async function renderBasic(args: { design: Design; content: ContentDoc; facts: FactSnapshot }): Promise<Omit<Rendered, "images">> {
  const pdf = args.content.kind === "resume" ? await basicResume(args.content, args.facts) : await basicLetter(args.content, args.facts, args.design);
  const contents = await readPdf(pdf);
  return { pdf, engine: "basic", fit: 0, checks: { passed: true, issues: [], pageCount: contents.pageCount, bodySizePt: 0, lastPageFill: lastPageFill(contents) } };
}

async function basicResume(content: ContentDoc, facts: FactSnapshot): Promise<Buffer> {
  const hidden = new Set(content.hiddenContacts);
  const text = (blocks: Array<{ text: string }>) => blocks.map((block) => `- ${block.text}`).join("\n");
  const experiences = content.experience.flatMap((item) => { const fact = facts.experience.find((entry) => entry.id === item.factId); const [timeFrom = "", timeTo = ""] = fact?.dates.split(" – ") ?? []; return fact ? [{ companyName: fact.company, role: fact.role, location: fact.location, timeFrom, timeTo, description: text(item.bullets) }] : []; });
  const projects = content.projects.flatMap((item) => { const fact = facts.projects.find((entry) => entry.id === item.factId); return fact ? [{ name: fact.name, description: text(item.bullets) }] : []; });
  const education = facts.education.find((item) => content.education.includes(item.id));
  const { bytes } = await renderResumePdf({
    template: "style1",
    profile: {
      name: facts.name, email: hidden.has("email") ? "" : facts.email, phone: hidden.has("phone") ? "" : facts.phone, website: hidden.has("website") ? "" : facts.website, linkedin: hidden.has("linkedin") ? "" : facts.linkedin,
      school: education?.school, major: education?.qualification, studyPeriod: education?.dates, profileSummary: content.summary?.text ?? "", skills: content.skills.flatMap((group) => group.items).join(", "), languages: content.showLanguages ? facts.languages : "", experiences, projects,
    },
    request: { selectedExperiences: experiences.map((_, i) => i), selectedProjects: projects.map((_, i) => i) },
  });
  return Buffer.from(bytes);
}

async function basicLetter(content: ContentDoc, facts: FactSnapshot, design: Design): Promise<Buffer> {
  const letter = content.letter;
  if (!letter) throw new Error("The letter has no text");
  const pdf = await PDFDocument.create();
  const { regular: regularFont, bold: boldFont } = await embedNotoSansFonts(pdf, { subset: true });
  const [width, height] = PAGE_MM[design.page].map((mm) => (mm / 25.4) * 72);
  const margin = 62;
  let page = pdf.addPage([width, height]);
  let y = height - 66;
  const draw = (value: string, font: PDFFont, size: number, gap: number) => {
    let current = "";
    const flush = () => {
      if (!current) return;
      if (y < 60) { page = pdf.addPage([width, height]); y = height - 66; }
      page.drawText(current, { x: margin, y, size, font, color: rgb(0.1, 0.12, 0.15) });
      y -= size * 1.45;
      current = "";
    };
    for (const word of cleanPdfText(value).split(/\s+/)) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width - margin * 2) { flush(); current = word; } else current = next;
    }
    flush();
    y -= gap;
  };
  const hidden = new Set(content.hiddenContacts);
  draw(facts.name, boldFont, 18, 0);
  draw([!hidden.has("email") && facts.email, !hidden.has("phone") && facts.phone].filter(Boolean).join("   "), regularFont, 9.5, 18);
  draw(letter.date, regularFont, 10.5, 10);
  letter.recipient.forEach((item, i) => draw(item, regularFont, 10.5, i === letter.recipient.length - 1 ? 10 : 0));
  for (const text of [letter.greeting, ...letter.paragraphs.map((item) => item.text), letter.closing]) draw(text, regularFont, 10.5, 8);
  draw(facts.name, boldFont, 10.5, 0);
  return Buffer.from(await pdf.save());
}
