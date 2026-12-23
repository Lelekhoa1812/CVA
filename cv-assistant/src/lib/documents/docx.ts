import JSZip from "jszip";
import { pageParts, PAGE_MM } from "./bind";
import { FONTS, type FontId } from "./font-catalog";
import { careerOrder } from "./layout";
import type { ContentDoc, Design, FactSnapshot } from "./types";

// Motivation vs Logic:
// Motivation: some recruiters and forms take only Word files, and people want to type in their own copy.
// Logic: the same words as the page in real Word styles (Heading 1, list bullets, a right tab for dates), one column, no tables or boxes.
// Only the accent colour and a common typeface come from the design, because a custom page does not survive in Word.

const esc = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MM = 56.6929; // twentieths of a point in a millimetre

type Run = { text: string; bold?: boolean; colour?: string; link?: string };
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

export async function buildDocx(design: Design, content: ContentDoc, facts: FactSnapshot): Promise<Buffer> {
  const parts = pageParts(design, content, facts);
  const accent = design.params.accent.replace("#", "").toUpperCase();
  const serif = /serif|garamond|times|georgia/i.test(FONTS[design.params.bodyFont as FontId]?.feel ?? "") && !/sans/i.test(FONTS[design.params.bodyFont as FontId]?.feel ?? "");
  const font = serif ? "Georgia" : "Calibri";
  const [width, height] = PAGE_MM[design.page].map((mm) => Math.round(mm * MM));
  const margin = Math.round(20 * MM);
  const links: string[] = [];
  const run = ({ text, bold, colour, link }: Run): string => {
    const props = `${bold ? "<w:b/>" : ""}${colour ? `<w:color w:val="${colour}"/>` : ""}`;
    const body = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${text.split("\t").map((piece) => `<w:t xml:space="preserve">${esc(piece)}</w:t>`).join("<w:tab/>")}</w:r>`;
    if (!link) return body;
    links.push(link);
    return `<w:hyperlink r:id="rIdL${links.length}">${body}</w:hyperlink>`;
  };
  const para = (style: string, runs: Run[] | string, extra = "") => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${(typeof runs === "string" ? [{ text: runs }] : runs).map(run).join("")}</w:p>`;
  const lines: string[] = [para("Title", parts.name)];
  if (parts.headline) lines.push(para("Subtitle", parts.headline));
  if (parts.contacts.length) lines.push(para("Contact", parts.contacts.flatMap((item, i) => [...(i ? [{ text: "  |  " }] : []), { text: item.text, link: item.href || undefined }])));
  if (parts.letter) {
    const { letter } = parts;
    lines.push(para("Normal", letter.date), ...letter.recipient.map((line, i) => para(i === letter.recipient.length - 1 ? "Normal" : "Tight", line)), para("Normal", letter.greeting), ...letter.paragraphs.map((text) => para("Normal", text)), para("Normal", letter.closing), para("Normal", [{ text: parts.name, bold: true }]));
  }
  // The career reads first in Word, whatever the page put beside it.
  const order = careerOrder(design);
  for (const id of order) {
    const section = parts.sections[id];
    if (!section) continue;
    lines.push(para("Heading1", section.label));
    if (section.text) lines.push(para("Normal", section.text));
    for (const group of section.groups ?? []) lines.push(para("Normal", [...(group.label ? [{ text: `${group.label}: `, bold: true }] : []), { text: group.items.join(", ") }]));
    for (const item of section.items ?? []) {
      lines.push(para("Heading2", [{ text: item.title }, ...(item.dates ? [{ text: `\t${item.dates}`, colour: "555555" }] : [])], item.dates ? `<w:tabs><w:tab w:val="right" w:pos="${width - margin * 2}"/></w:tabs>` : ""));
      const where = [item.org, item.location].filter(Boolean).join(", ");
      if (where) lines.push(para("Tight", where, item.bullets.length ? "<w:keepNext/>" : ""));
      lines.push(...item.bullets.map((text) => para("ListBullet", text, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')));
    }
  }
  const style = (id: string, name: string, type: { based?: string; p?: string; r?: string; next?: string }) => `<w:style w:type="paragraph" w:styleId="${id}"${id === "Normal" ? ' w:default="1"' : ""}><w:name w:val="${name}"/>${type.based ? `<w:basedOn w:val="${type.based}"/>` : ""}${type.next ? `<w:next w:val="${type.next}"/>` : ""}<w:qFormat/><w:pPr>${type.p ?? ""}</w:pPr><w:rPr>${type.r ?? ""}</w:rPr></w:style>`;
  const styles = `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:cs="${font}" w:eastAsia="${font}"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-AU"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${[
    style("Normal", "Normal", {}), style("Tight", "Tight", { based: "Normal", p: '<w:spacing w:after="40"/>' }),
    style("Title", "Title", { based: "Normal", next: "Normal", p: '<w:spacing w:after="40" w:line="240" w:lineRule="auto"/>', r: `<w:b/><w:color w:val="${accent}"/><w:sz w:val="48"/>` }),
    style("Subtitle", "Subtitle", { based: "Normal", next: "Normal", p: '<w:spacing w:after="60"/>', r: '<w:color w:val="555555"/><w:sz w:val="24"/>' }), style("Contact", "Contact", { based: "Normal", p: '<w:spacing w:after="200"/>' }),
    style("Heading1", "heading 1", { based: "Normal", next: "Normal", p: `<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${accent}"/></w:pBdr><w:spacing w:before="240" w:after="100"/><w:outlineLvl w:val="0"/>`, r: `<w:b/><w:color w:val="${accent}"/><w:sz w:val="26"/>` }),
    style("Heading2", "heading 2", { based: "Normal", next: "Normal", p: `<w:keepNext/><w:tabs><w:tab w:val="right" w:pos="${width - margin * 2}"/></w:tabs><w:spacing w:before="120" w:after="20"/><w:outlineLvl w:val="1"/>`, r: "<w:b/>" }),
    style("ListBullet", "List Bullet", { based: "Normal", p: '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:spacing w:after="40"/>' }),
  ].join("")}</w:styles>`;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[["/word/document.xml", "document.main"], ["/word/styles.xml", "styles"], ["/word/numbering.xml", "numbering"]].map(([name, type]) => `<Override PartName="${name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`).join("")}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rels = (items: string[]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;
  zip.file("_rels/.rels", rels([`<Relationship Id="rId1" Type="${rel}/officeDocument" Target="word/document.xml"/>`, '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>']));
  zip.file("docProps/core.xml", `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(`${parts.name} ${content.kind === "letter" ? "cover letter" : "resume"}`)}</dc:title><dc:creator>${esc(parts.name)}</dc:creator></cp:coreProperties>`);
  zip.file("word/document.xml", `${HEAD}<w:document ${NS}><w:body>${lines.join("")}<w:sectPr><w:pgSz w:w="${width}" w:h="${height}"/><w:pgMar w:top="${margin}" w:right="${margin}" w:bottom="${margin}" w:left="${margin}" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  zip.file("word/styles.xml", styles);
  zip.file("word/numbering.xml", `${HEAD}<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`);
  zip.file("word/_rels/document.xml.rels", rels([`<Relationship Id="rId1" Type="${rel}/styles" Target="styles.xml"/>`, `<Relationship Id="rId2" Type="${rel}/numbering" Target="numbering.xml"/>`, ...links.map((href, i) => `<Relationship Id="rIdL${i + 1}" Type="${rel}/hyperlink" Target="${esc(href)}" TargetMode="External"/>`)]));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
