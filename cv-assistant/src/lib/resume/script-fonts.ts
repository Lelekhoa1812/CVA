import fs from 'fs';
import path from 'path';

// Motivation vs Logic:
// Motivation: the bundled Noto Sans covers Latin, Greek and Cyrillic only, so Chinese, Japanese, Korean, Arabic, Hebrew and emoji came out as boxes or were refused.
// Logic: the Fontsource packages ship each script as many small woff2 subsets, each with a unicode-range in its CSS. Read those ranges once, pick the
// one subset that covers each character, and embed only the subsets a document uses. Japanese is chosen when the text has kana, because Han characters
// are shared code points and Japanese glyphs are the right ones beside kana. Only the 400 and 700 weights are read, the two the documents use.

export type ScriptPackage = 'jp' | 'sc' | 'kr' | 'arabic' | 'hebrew' | 'emoji';
export type ScriptWeight = 400 | 700;
export type ScriptFace = { pkg: ScriptPackage; weight: ScriptWeight; file: string; ranges: Array<[number, number]> };

const DIRECTORIES: Record<ScriptPackage, string> = {
  jp: 'noto-sans-jp',
  sc: 'noto-sans-sc',
  kr: 'noto-sans-kr',
  arabic: 'noto-sans-arabic',
  hebrew: 'noto-sans-hebrew',
  emoji: 'noto-emoji',
};

/** Right-to-left scripts need shaping and bidirectional ordering, which the pdf-lib paths do not do, so only Chromium prints them. */
export const PDF_LIB_PACKAGES: ScriptPackage[] = ['jp', 'sc', 'kr', 'emoji'];
export const ALL_PACKAGES: ScriptPackage[] = ['jp', 'sc', 'kr', 'arabic', 'hebrew', 'emoji'];
/**
 * Packages the Documents export (Chromium) may use. Arabic is left out: Chromium draws it joined and right to left, but the PDF text layer
 * loses letters (some have no text mapping), so an application or search would read a different text from the one printed. Arabic is refused
 * until that is fixed; Hebrew reads back letter for letter.
 */
export const DOCUMENT_PACKAGES: ScriptPackage[] = ['jp', 'sc', 'kr', 'hebrew', 'emoji'];

const ROOT = path.join(process.cwd(), 'node_modules', '@fontsource');
const faceCache = new Map<string, ScriptFace[]>();

function parseRanges(value: string): Array<[number, number]> {
  return value.split(',').map((part) => part.trim()).filter(Boolean).map((part) => {
    const [from, to] = part.replace(/U\+/gi, '').split('-');
    const start = parseInt(from, 16);
    const end = to ? parseInt(to, 16) : start;
    return [start, end] as [number, number];
  });
}

/** The normal-style faces of one package at one weight, in the order the CSS lists them. */
export function facesOf(pkg: ScriptPackage, weight: ScriptWeight): ScriptFace[] {
  const key = `${pkg}-${weight}`;
  const hit = faceCache.get(key);
  if (hit) return hit;
  const dir = path.join(ROOT, DIRECTORIES[pkg]);
  const css = fs.readFileSync(path.join(dir, `${weight}.css`), 'utf8');
  const faces: ScriptFace[] = [];
  for (const block of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    if (!/font-style:\s*normal/.test(block)) continue;
    const file = /url\(\.\/files\/([^)]+\.woff2)\)/.exec(block)?.[1];
    const range = /unicode-range:\s*([^;]+);/.exec(block)?.[1];
    if (!file || !range) continue;
    faces.push({ pkg, weight, file: path.join(dir, 'files', file), ranges: parseRanges(range) });
  }
  faceCache.set(key, faces);
  return faces;
}

const pick = new Map<string, ScriptFace | null>();

/** The subset that draws this character, from the packages in order of preference. Null when no package can draw it. */
export function faceFor(char: string, weight: ScriptWeight, packages: ScriptPackage[]): ScriptFace | null {
  const code = char.codePointAt(0) ?? 0;
  const key = `${code}-${weight}-${packages.join(',')}`;
  if (pick.has(key)) return pick.get(key) ?? null;
  let found: ScriptFace | null = null;
  for (const pkg of packages) {
    found = facesOf(pkg, weight).find((face) => face.ranges.some(([from, to]) => code >= from && code <= to)) ?? null;
    if (found) break;
  }
  pick.set(key, found);
  return found;
}

/** Hiragana, Katakana and their half-width forms. Their presence makes Han characters Japanese. */
export function hasKana(text: string): boolean {
  return /[\u3040-\u30FF\uFF66-\uFF9D]/.test(text);
}

/** Packages in preference order for Han characters: Japanese when the text has kana, otherwise Chinese. */
export function packagesFor(text: string, allowed: ScriptPackage[]): ScriptPackage[] {
  const preferred: ScriptPackage[] = hasKana(text) ? ['jp', 'sc', 'kr', 'arabic', 'hebrew', 'emoji'] : ['sc', 'jp', 'kr', 'arabic', 'hebrew', 'emoji'];
  return preferred.filter((pkg) => allowed.includes(pkg));
}

/** True when one of the packages can draw the character. Does not consider the Latin font. */
export function scriptCovers(char: string, packages: ScriptPackage[]): boolean {
  return faceFor(char, 400, packages) !== null;
}
