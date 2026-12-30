import fs from 'fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { faceFor, packagesFor, PDF_LIB_PACKAGES, type ScriptFace, type ScriptWeight } from '@/lib/resume/script-fonts';
import { woff2ToTrueType } from '@/lib/resume/woff2-ttf';

// Motivation vs Logic:
// Motivation: one pdf-lib font cannot draw a line that mixes Latin with Chinese, Japanese, Korean or emoji, and the layout code measures and draws
// through one font object.
// Logic: wrap the Latin font and the few script subsets a text needs in one object with the same width and draw calls. A line is split into runs by
// the font that draws each character. Latin-only text is one run, so its output is the same call as before.

export class ScriptFont {
  private readonly covered: Set<number>;

  constructor(readonly primary: PDFFont, private readonly fallback: ReadonlyMap<number, PDFFont>) {
    this.covered = new Set(primary.getCharacterSet());
  }

  /** The font that draws each stretch of the text, in order. */
  runs(text: string): Array<{ font: PDFFont; text: string }> {
    const runs: Array<{ font: PDFFont; text: string }> = [];
    for (const char of text) {
      const code = char.codePointAt(0) ?? 0;
      const font = this.covered.has(code) ? this.primary : (this.fallback.get(code) ?? this.primary);
      const last = runs[runs.length - 1];
      if (last && last.font === font) last.text += char;
      else runs.push({ font, text: char });
    }
    return runs;
  }

  widthOfTextAtSize(text: string, size: number): number {
    return this.runs(text).reduce((total, run) => total + run.font.widthOfTextAtSize(run.text, size), 0);
  }

  heightAtSize(size: number): number {
    return this.primary.heightAtSize(size);
  }
}

/** Draws text at a position, one run at a time. Latin-only text is a single call, as before. */
export function drawScriptText(page: PDFPage, font: ScriptFont, text: string, options: { x: number; y: number; size: number; color: RGB }) {
  let cursor = options.x;
  for (const run of font.runs(text)) {
    page.drawText(run.text, { x: cursor, y: options.y, size: options.size, font: run.font, color: options.color });
    cursor += run.font.widthOfTextAtSize(run.text, options.size);
  }
}

// pdf-lib cannot embed woff2 (see woff2-ttf.ts), so each subset is read once per process and kept as TrueType.
const trueTypeCache = new Map<string, Uint8Array>();
function trueTypeOf(file: string): Uint8Array {
  let bytes = trueTypeCache.get(file);
  if (!bytes) {
    bytes = woff2ToTrueType(fs.readFileSync(file));
    trueTypeCache.set(file, bytes);
  }
  return bytes;
}

/**
 * Wraps the primary font for a document. Each character the primary font lacks gets the bundled subset that draws it, embedded once.
 * Call findUnsupportedScripts first: a character that no subset covers is drawn with the primary font.
 */
export async function embedScriptFont(pdf: PDFDocument, primary: PDFFont, text: string, weight: ScriptWeight): Promise<ScriptFont> {
  pdf.registerFontkit(fontkit);
  const covered = new Set(primary.getCharacterSet());
  const packages = packagesFor(text, PDF_LIB_PACKAGES);
  const byFile = new Map<string, { face: ScriptFace; chars: Set<number> }>();
  for (const char of new Set(text)) {
    const code = char.codePointAt(0) ?? 0;
    if (covered.has(code)) continue;
    const face = faceFor(char, weight, packages);
    if (!face) continue;
    const entry = byFile.get(face.file) ?? { face, chars: new Set<number>() };
    entry.chars.add(code);
    byFile.set(face.file, entry);
  }
  const fallback = new Map<number, PDFFont>();
  for (const { face, chars } of byFile.values()) {
    const font = await pdf.embedFont(trueTypeOf(face.file), { subset: true });
    for (const code of chars) fallback.set(code, font);
  }
  return new ScriptFont(primary, fallback);
}

/** Wraps a font that is already the whole document font, such as Times or Helvetica, with nothing to fall back to. */
export function plainScriptFont(font: PDFFont): ScriptFont {
  return new ScriptFont(font, new Map());
}
