import { PDFDocument, type PDFPage, rgb, StandardFonts } from 'pdf-lib';
import { drawScriptText, embedScriptFont, plainScriptFont, ScriptFont } from '@/lib/resume/script-font';
import { findUnsupportedScripts, isStandardFontSafe, PdfTextError } from '@/lib/resume/pdf-text';
import { buildJustifiedTextLines, wrapTextLines } from '@/app/api/resume/pdf-layout';
import { embedNotoSansFonts } from '@/app/api/resume/embed-noto-sans-fonts';
import { getCoverLetterContactDetails } from '@/lib/cover-letter';

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MAX_PDF_BYTES = 512 * 1024;

const INK = rgb(0.085, 0.105, 0.135);
const MUTED = rgb(0.34, 0.38, 0.44);
const ACCENT = rgb(0.055, 0.145, 0.285);
const ACCENT_SOFT = rgb(0.86, 0.905, 0.955);
const PANEL = rgb(0.972, 0.978, 0.986);
const BORDER = rgb(0.80, 0.845, 0.90);
const WHITE = rgb(1, 1, 1);

type RenderPreset = {
  name: 'premium' | 'compact' | 'micro';
  marginX: number;
  topMargin: number;
  bottomMargin: number;
  bodySize: number;
  bodyLineHeight: number;
  headerNameSize: number;
  headerInfoSize: number;
  metaSize: number;
  paragraphGap: number;
  furniture: boolean;
  justify: boolean;
  preferStandardFonts: boolean;
};

const RENDER_PRESETS: RenderPreset[] = [
  {
    name: 'premium',
    marginX: 62,
    topMargin: 56,
    bottomMargin: 58,
    bodySize: 10.9,
    bodyLineHeight: 16.4,
    headerNameSize: 21,
    headerInfoSize: 8.4,
    metaSize: 9.5,
    paragraphGap: 9,
    furniture: true,
    justify: true,
    preferStandardFonts: false,
  },
  {
    name: 'compact',
    marginX: 56,
    topMargin: 50,
    bottomMargin: 50,
    bodySize: 10.15,
    bodyLineHeight: 14.8,
    headerNameSize: 18.5,
    headerInfoSize: 7.8,
    metaSize: 8.8,
    paragraphGap: 6.5,
    furniture: true,
    justify: false,
    preferStandardFonts: true,
  },
  {
    name: 'micro',
    marginX: 50,
    topMargin: 46,
    bottomMargin: 46,
    bodySize: 9.65,
    bodyLineHeight: 13.9,
    headerNameSize: 17.25,
    headerInfoSize: 7.3,
    metaSize: 8.3,
    paragraphGap: 5.5,
    furniture: false,
    justify: false,
    preferStandardFonts: true,
  },
];

function normalizeLine(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// A date or recipient counts only when the whole line is one. A sentence that merely contains a date is body text.
// Accepted: "15 December 2026", "December 15, 2026", "15th December 2026", "30/12/2026", "30-12-2026", and any of these after a place ("Sydney, 15 December 2026").
const PLACE_PREFIX = "(?:[A-Za-z][A-Za-z .'-]{1,40}(?:\\s+(?:NSW|VIC|QLD|SA|WA|TAS|NT|ACT))?,\\s*)?";
const DATE_LINE = new RegExp(
  `^${PLACE_PREFIX}(?:\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]+\\s+\\d{4}|[A-Za-z]+\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4})$`,
);

function isDateLine(value: string) {
  return DATE_LINE.test(value.trim());
}

// "Dear Hiring Manager" is a salutation, which is body text, so only the recipient label itself counts.
// "Attention: Jane Smith" and "Attn: Hiring Manager" are recipient lines when the value is a short name or title, not a sentence.
const ATTENTION_LINE = /^(?:attention|attn)\s*[.:]\s*(.+)$/i;
function isRecipientLine(value: string, company: string) {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (company && normalizeLine(trimmed) === normalizeLine(company)) return true;
  const attention = trimmed.match(ATTENTION_LINE);
  if (attention) return isAddressPart(attention[1]);
  return /^(hiring manager|hiring team|recruitment team)$/i.test(trimmed);
}

// A whole value that is a phone number, email address or web address. Labels such as "Phone:" are allowed.
const LABELLED_VALUE = /^(phone|mobile|tel|email|e-mail|linkedin|website|web|languages|address|postal address)\s*:\s*(.+)$/i;
const EMAIL_VALUE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const WEB_VALUE = /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i;
const PHONE_VALUE = /^\+?[\d\s()./-]+$/;

function isContactValue(value: string) {
  const trimmed = value.trim();
  if (EMAIL_VALUE.test(trimmed) || WEB_VALUE.test(trimmed)) return true;
  return PHONE_VALUE.test(trimmed) && (trimmed.match(/\d/g) || []).length >= 8;
}

/** A letterhead part: the applicant's name, or a contact value, with or without its label. */
function isLetterheadPart(part: string, name: string) {
  const labelled = part.match(LABELLED_VALUE);
  if (labelled) {
    const label = labelled[1].toLowerCase();
    if (label === 'address' || label === 'postal address') return isAddressPart(labelled[2]);
    return label === 'languages' || isContactValue(labelled[2]);
  }
  return isContactValue(part) || (!!name && normalizeLine(part) === name);
}

// Small words that sit inside a street or company name, such as "Level 4 of the Tower" or "Suite 2 on George".
const ADDRESS_CONNECTORS = new Set(['of', 'the', 'and', 'on', 'at', 'upon', 'de', 'la', 'du', 'le']);

/**
 * A short line that could be a postal address or a company name, such as "Level 4, 10 Smith St", "Unit 3, 45 George Street,
 * Parramatta NSW 2150" or "Acme Pty Ltd". A sentence is never one: it ends with punctuation or has a sentence break in it.
 * Abbreviations such as "St." and "Rd." are allowed.
 */
function isAddressPart(part: string) {
  const trimmed = part.trim();
  if (/[!?;:]/.test(trimmed) || /[.]$/.test(trimmed) || /[a-z]{3,}\.\s/.test(trimmed)) return false;
  const words = trimmed.split(/\s+/);
  return words.length <= 10 && words.every((word) => /^[A-Z0-9(]/.test(word) || /\d/.test(word) || ADDRESS_CONNECTORS.has(word));
}

function isSentenceLine(line: string) {
  return /[.!?]$/.test(line.trim());
}

/** A first block is a letterhead only when it is a few short lines of the name and contact values, with no sentence. */
function isLetterheadBlock(block: string[], name: string) {
  if (block.length > 4 || block.some((line) => line.length > 82 || isSentenceLine(line))) return false;
  const parts = block.flatMap((line) => line.split(/\s*[|·•]\s*/)).map((part) => part.trim()).filter(Boolean);
  return parts.some((part) => isLetterheadPart(part, name)) && parts.every((part) => isLetterheadPart(part, name) || isAddressPart(part));
}

/** A block that is only a date and a recipient (with its address), with no sentence in it. */
function isDateOrRecipientBlock(block: string[], company: string) {
  if (block.length > 4 || block.some((line) => line.length > 82 || isSentenceLine(line))) return false;
  const decisive = block.some((line) => isDateLine(line) || isRecipientLine(line, company));
  return decisive && block.every((line) => isDateLine(line) || isRecipientLine(line, company) || isAddressPart(line));
}

function splitClosingLine(value: string) {
  const match = value
    .trim()
    .match(/^(kind regards|best regards|warm regards|regards|sincerely|yours sincerely|yours faithfully),?\s*(.*)$/i);
  if (!match) return null;

  const closing = `${match[1]},`;
  const signature = match[2]?.trim();
  return signature ? [closing, signature] : [closing];
}

function normalizeLetterBlocks(blocks: string[][]) {
  const normalizedBlocks: string[] = [];

  for (const block of blocks) {
    let currentParagraph: string[] = [];
    let closingLines: string[] = [];

    for (const line of block) {
      const closingLine = splitClosingLine(line);
      if (closingLine) {
        if (currentParagraph.length) {
          normalizedBlocks.push(currentParagraph.join(' ').trim());
          currentParagraph = [];
        }
        closingLines = closingLine;
        continue;
      }

      if (closingLines.length) {
        closingLines.push(line);
      } else {
        currentParagraph.push(line);
      }
    }

    if (currentParagraph.length) {
      normalizedBlocks.push(currentParagraph.join(' ').trim());
    }
    if (closingLines.length) {
      normalizedBlocks.push(closingLines.join('\n').trim());
    }
  }

  return normalizedBlocks.filter(Boolean);
}

function extractLetterParagraphs(args: {
  coverLetter: string;
  company: string;
  profile: ReturnType<typeof getCoverLetterContactDetails>;
}) {
  const rawBlocks = args.coverLetter
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((block) => block.split('\n').map((line) => line.trim()).filter(Boolean))
    .filter((block) => block.length > 0);

  if (!rawBlocks.length) return [];

  const normalizedName = normalizeLine(args.profile.name);
  let startIndex = isLetterheadBlock(rawBlocks[0], normalizedName) ? 1 : 0;
  // Up to a date block and a recipient block may sit between the letterhead and the body. Only whole-block front matter is removed.
  for (let skipped = 0; skipped < 2 && startIndex < rawBlocks.length && isDateOrRecipientBlock(rawBlocks[startIndex], args.company); skipped += 1) {
    startIndex += 1;
  }

  return normalizeLetterBlocks(rawBlocks.slice(startIndex));
}

function toFilenameFragment(value: string) {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return normalized || 'cover-letter';
}

function drawRightAlignedText(args: {
  page: PDFPage;
  text: string;
  xRight: number;
  y: number;
  size: number;
  font: ScriptFont;
  color?: ReturnType<typeof rgb>;
}) {
  const width = args.font.widthOfTextAtSize(args.text, args.size);
  drawScriptText(args.page, args.font, args.text, { x: args.xRight - width, y: args.y, size: args.size, color: args.color || INK });
}

function drawCharacterSpacedText(args: {
  page: PDFPage;
  text: string;
  x: number;
  y: number;
  size: number;
  font: ScriptFont;
  color: ReturnType<typeof rgb>;
  tracking: number;
}) {
  let cursor = args.x;
  for (const char of args.text) {
    drawScriptText(args.page, args.font, char, { x: cursor, y: args.y, size: args.size, color: args.color });
    cursor += args.font.widthOfTextAtSize(char, args.size) + args.tracking;
  }
}

function fallbackParagraphs(coverLetter: string) {
  return coverLetter
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

async function createFonts(pdf: PDFDocument, textCorpus: string, preset: RenderPreset): Promise<{ regular: ScriptFont; bold: ScriptFont }> {
  const canUseStandard = preset.preferStandardFonts && isStandardFontSafe(textCorpus);
  if (canUseStandard) {
    return {
      regular: plainScriptFont(await pdf.embedFont(StandardFonts.Helvetica)),
      bold: plainScriptFont(await pdf.embedFont(StandardFonts.HelveticaBold)),
    };
  }

  const fonts = await embedNotoSansFonts(pdf, { subset: true });
  const missing = findUnsupportedScripts(textCorpus, new Set(fonts.regular.getCharacterSet()));
  if (missing.length) throw new PdfTextError(missing);
  return {
    regular: await embedScriptFont(pdf, fonts.regular, textCorpus, 400),
    bold: await embedScriptFont(pdf, fonts.bold, textCorpus, 700),
  };
}

async function renderCoverLetterPdf(args: {
  coverLetter: string;
  company: string;
  contactDetails: ReturnType<typeof getCoverLetterContactDetails>;
  paragraphs: string[];
  formattedDate: string;
  preset: RenderPreset;
}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${args.company || 'Candidate'} Cover Letter`);
  pdf.setAuthor(args.contactDetails.name || 'CV Assistant');
  pdf.setSubject('Cover Letter');
  pdf.setCreator('CV Assistant');
  pdf.setProducer('CV Assistant');

  const textCorpus = [args.coverLetter, args.company, args.contactDetails.name, ...args.contactDetails.letterheadLines].join('\n');
  const fonts = await createFonts(pdf, textCorpus, args.preset);
  const regularFont = fonts.regular;
  const boldFont = fonts.bold;

  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let pageNumber = 1;
  const left = args.preset.marginX;
  const right = PAGE_WIDTH - args.preset.marginX;
  const contentWidth = right - left;
  let y = PAGE_HEIGHT - args.preset.topMargin;

  function drawPageFurniture() {
    if (args.preset.furniture) {
      page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 15, width: PAGE_WIDTH, height: 15, color: ACCENT });
      page.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: 6, color: ACCENT_SOFT });
      page.drawRectangle({ x: 38, y: args.preset.bottomMargin - 3, width: 2, height: PAGE_HEIGHT - args.preset.topMargin - args.preset.bottomMargin + 4, color: ACCENT_SOFT });
    }

    page.drawLine({
      start: { x: left, y: args.preset.bottomMargin - 18 },
      end: { x: right, y: args.preset.bottomMargin - 18 },
      thickness: 0.45,
      color: BORDER,
    });

    drawRightAlignedText({
      page,
      text: `Page ${pageNumber}`,
      xRight: right,
      y: args.preset.bottomMargin - 33,
      size: 7.2,
      font: regularFont,
      color: MUTED,
    });
  }

  function addPage() {
    pageNumber += 1;
    page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    drawPageFurniture();
    y = PAGE_HEIGHT - args.preset.topMargin - 14;
  }

  function ensureSpace(requiredHeight: number) {
    if (y - requiredHeight < args.preset.bottomMargin) {
      addPage();
    }
  }

  function drawLabelValue(label: string, valueLines: string[], x: number, width: number) {
    drawCharacterSpacedText({
      page,
      text: label.toUpperCase(),
      x,
      y,
      size: 7,
      font: boldFont,
      color: ACCENT,
      tracking: 0.8,
    });
    y -= 12;

    for (const line of valueLines.flatMap((value) => wrapTextLines(value, regularFont, args.preset.metaSize, width))) {
      drawScriptText(page, regularFont, line, { x, y, size: args.preset.metaSize, color: INK });
      y -= args.preset.metaSize + 3.2;
    }
  }

  function drawParagraph(paragraph: string) {
    const paragraphLines = paragraph.includes('\n')
      ? paragraph.split('\n').flatMap((line) => wrapTextLines(line, regularFont, args.preset.bodySize, contentWidth))
      : buildJustifiedTextLines(paragraph, regularFont, args.preset.bodySize, contentWidth).map((line) => line.text);

    // A paragraph that fits a page stays together. A longer one starts here and flows on, a line at a time.
    const height = paragraphLines.length * args.preset.bodyLineHeight + args.preset.paragraphGap + 2;
    const pageHeight = PAGE_HEIGHT - args.preset.topMargin - 14 - args.preset.bottomMargin;
    if (height <= pageHeight) ensureSpace(height);

    if (paragraph.includes('\n')) {
      for (const line of paragraphLines) {
        ensureSpace(args.preset.bodyLineHeight);
        drawScriptText(page, regularFont, line, { x: left, y, size: args.preset.bodySize, color: INK });
        y -= args.preset.bodyLineHeight;
      }
      y -= args.preset.paragraphGap;
      return;
    }

    const justifiedLines = buildJustifiedTextLines(paragraph, regularFont, args.preset.bodySize, contentWidth);
    for (const line of justifiedLines) {
      ensureSpace(args.preset.bodyLineHeight);
      if (args.preset.justify && line.justify && line.words.length > 1) {
        const wordsWidth = line.words.reduce((total, word) => total + regularFont.widthOfTextAtSize(word, args.preset.bodySize), 0);
        const gap = Math.max(3, (contentWidth - wordsWidth) / (line.words.length - 1));
        let x = left;
        for (const word of line.words) {
          drawScriptText(page, regularFont, word, { x, y, size: args.preset.bodySize, color: INK });
          x += regularFont.widthOfTextAtSize(word, args.preset.bodySize) + gap;
        }
      } else {
        drawScriptText(page, regularFont, line.text, { x: left, y, size: args.preset.bodySize, color: INK });
      }
      y -= args.preset.bodyLineHeight;
    }

    y -= args.preset.paragraphGap;
  }

  drawPageFurniture();

  const headerName = args.contactDetails.name || 'Candidate';
  const headerNameLines = wrapTextLines(headerName, boldFont, args.preset.headerNameSize, Math.floor(contentWidth * 0.64));
  for (const line of headerNameLines) {
    drawScriptText(page, boldFont, line, { x: left, y, size: args.preset.headerNameSize, color: INK });
    y -= args.preset.headerNameSize + 0.8;
  }

  drawRightAlignedText({
    page,
    text: 'COVER LETTER',
    xRight: right,
    y: PAGE_HEIGHT - args.preset.topMargin + 1,
    size: 8.3,
    font: boldFont,
    color: ACCENT,
  });

  const contactLines = args.contactDetails.letterheadLines.flatMap((line) =>
    wrapTextLines(line, regularFont, args.preset.headerInfoSize, contentWidth),
  );
  if (contactLines.length) {
    y -= 4;
    for (const line of contactLines) {
      drawScriptText(page, regularFont, line, { x: left, y, size: args.preset.headerInfoSize, color: MUTED });
      y -= args.preset.headerInfoSize + 2;
    }
  }

  y -= args.preset.name === 'micro' ? 10 : 14;
  page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 1.1, color: ACCENT });
  y -= args.preset.name === 'micro' ? 16 : 22;

  const columnWidth = (contentWidth - 32) / 2;
  const recipient = ['Hiring Team', args.company || 'Target Company'];
  const recipientLines = recipient.flatMap((value) => wrapTextLines(value, regularFont, args.preset.metaSize, columnWidth)).length;
  // The panel grows with a long company name, so the letter starts below it.
  const panelHeight = Math.max(args.preset.name === 'micro' ? 48 : args.preset.name === 'compact' ? 54 : 64, 24 + recipientLines * (args.preset.metaSize + 3.2));
  ensureSpace(panelHeight + 16);
  page.drawRectangle({
    x: left,
    y: y - panelHeight + 9,
    width: contentWidth,
    height: panelHeight,
    color: args.preset.furniture ? PANEL : WHITE,
    borderColor: BORDER,
    borderWidth: 0.5,
  });

  const panelTop = y - 8;
  y = panelTop;
  drawLabelValue('Date', [args.formattedDate], left + 15, columnWidth);
  y = panelTop;
  drawLabelValue('To', recipient, left + 24 + columnWidth, columnWidth);
  y = panelTop - panelHeight + 1;

  const bodyParagraphs = args.paragraphs.length ? args.paragraphs : fallbackParagraphs(args.coverLetter);
  for (const paragraph of bodyParagraphs) {
    drawParagraph(paragraph);
  }

  return pdf.save({ useObjectStreams: true, addDefaultPage: false });
}

async function renderWithCompressionFallback(args: {
  coverLetter: string;
  company: string;
  contactDetails: ReturnType<typeof getCoverLetterContactDetails>;
  paragraphs: string[];
  formattedDate: string;
}) {
  const renders = [] as { bytes: Uint8Array; preset: RenderPreset }[];

  for (const preset of RENDER_PRESETS) {
    const bytes = await renderCoverLetterPdf({ ...args, preset });
    renders.push({ bytes, preset });
    if (bytes.length <= MAX_PDF_BYTES) {
      return { bytes, compressed: preset.name !== 'premium', presetName: preset.name, withinLimit: true };
    }
  }

  const smallest = renders.reduce((best, current) => (current.bytes.length < best.bytes.length ? current : best));
  return {
    bytes: smallest.bytes,
    compressed: true,
    presetName: smallest.preset.name,
    withinLimit: smallest.bytes.length <= MAX_PDF_BYTES,
  };
}

export { extractLetterParagraphs, renderWithCompressionFallback, toFilenameFragment };
