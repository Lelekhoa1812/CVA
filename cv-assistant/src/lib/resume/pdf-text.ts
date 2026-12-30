import { NextResponse } from 'next/server';
import { errorCodeFor } from "@/lib/http/error";
import { PDF_LIB_PACKAGES, packagesFor, scriptCovers } from "@/lib/resume/script-fonts";

// Motivation vs Logic:
// Motivation: pasted text with C1 control characters (U+0080 to U+009F) made pdf-lib throw "WinAnsi cannot encode" and the whole export returned
// a 500, and scripts the bundled font has no glyphs for (CJK, Arabic, Hebrew, Thai, emoji) were drawn as empty boxes with no warning.
// Logic: strip characters that can never be drawn before any measuring, and after the font is chosen, refuse with a clear 422 if some remaining
// character has no glyph, instead of handing the user a PDF full of boxes.
// Update: Chinese, Japanese, Korean and emoji now have bundled subsets (script-fonts.ts), so they are drawn. Arabic and Hebrew need shaping and
// right-to-left ordering that pdf-lib does not do, so on these paths they are still refused; the Documents export prints them through Chromium.

const UNDRAWABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFE00-\uFE0F\uFEFF]/g;

export function cleanPdfText(value: string | null | undefined): string {
  return (value || '').replace(/[\u2028\u2029]/g, '\n').replace(UNDRAWABLE, '');
}

/** True when the text can use the built-in Latin fonts: no code point above U+00FF after cleaning. */
export function isStandardFontSafe(value: string): boolean {
  return [...cleanPdfText(value)].every((char) => (char.codePointAt(0) ?? 0) <= 255);
}

export class PdfTextError extends Error {
  constructor(readonly scripts: string[]) {
    super(`The PDF font has no glyphs for: ${scripts.join(', ')}.`);
    this.name = 'PdfTextError';
  }
}

const SCRIPT_RANGES: Array<[string, RegExp]> = [
  ['Chinese, Japanese or Korean text', /[\u1100-\u11FF\u2E80-\u9FFF\uA960-\uA97F\uAC00-\uD7FF\uF900-\uFAFF\uFF00-\uFFEF]|[\u{20000}-\u{2FFFF}]/u],
  ['Arabic text (right-to-left)', /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/],
  ['Hebrew text (right-to-left)', /[\u0590-\u05FF]/],
  ['Thai text', /[\u0E00-\u0E7F]/],
  ['Devanagari text', /[\u0900-\u097F]/],
  ['emoji', /[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u],
];

/** Names the scripts in `text` that the given set of supported code points, plus the bundled pdf-lib script subsets, cannot draw. Whitespace is ignored. */
export function findUnsupportedScripts(text: string, supported: ReadonlySet<number>): string[] {
  const missing = new Set<string>();
  const cleaned = cleanPdfText(text);
  const packages = packagesFor(cleaned, PDF_LIB_PACKAGES);
  for (const char of cleaned) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 32 || supported.has(code) || scriptCovers(char, packages)) continue;
    const script = SCRIPT_RANGES.find(([, pattern]) => pattern.test(char));
    missing.add(script ? script[0] : 'some special characters');
  }
  return [...missing];
}

export function pdfErrorResponse(error: unknown): NextResponse {
  if (error instanceof PdfTextError) {
    return NextResponse.json({ error: `This document contains ${error.scripts.join(', ')}, which the PDF export cannot draw yet. Remove or replace it and try again.`, code: errorCodeFor(422) },
      { status: 422 });
  }
  console.error('PDF export failed', error instanceof Error ? error.name : 'unknown');
  return NextResponse.json({ error: 'The PDF could not be generated.', code: errorCodeFor(500) }, { status: 500 });
}
