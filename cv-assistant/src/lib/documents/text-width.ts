import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { FONTS, type FontId } from "./font-catalog";

// Measures and draws letters from the font files, so a long name can be sized before the page is printed and initials can be drawn as shapes.

type Glyph = { path: { toSVG(): string; bbox: { minX: number; minY: number; maxX: number; maxY: number } }; advanceWidth: number };
type Face = { unitsPerEm: number; hasGlyphForCodePoint(code: number): boolean; glyphForCodePoint(code: number): Glyph };
const faces = new Map<string, Promise<Face | null>>();

function face(id: FontId, weight: number, subset: string): Promise<Face | null> {
  const file = path.join(process.cwd(), "node_modules", "@fontsource", id, "files", `${id}-${subset}-${weight}-normal.woff2`);
  let hit = faces.get(file);
  if (!hit) { hit = readFile(file).then((bytes) => fontkit.create(bytes) as unknown as Face).catch(() => null); faces.set(file, hit); }
  return hit;
}

async function glyphs(id: FontId, weight: number, text: string): Promise<Array<{ glyph: Glyph; em: number } | null>> {
  const best = FONTS[id].regularOnly ? 400 : weight === 600 && (id === "carlito" || id === "lato") ? 700 : weight;
  const loaded: Array<Face | null> = [];
  for (const subset of ["latin", "latin-ext", "vietnamese"]) if (subset === "latin" || /[^\u0000-\u00FF]/.test(text)) loaded.push(await face(id, best, subset));
  return [...text].map((char) => { const code = char.codePointAt(0)!; const found = loaded.find((item) => item?.hasGlyphForCodePoint(code)); return found ? { glyph: found.glyphForCodePoint(code), em: found.unitsPerEm } : null; });
}

/** Width of the text at 1 pt, in points. Letters the font does not have count as an average letter. */
export async function textWidth(id: FontId, weight: number, text: string): Promise<number> {
  return (await glyphs(id, weight, text)).reduce((sum, item) => sum + (item ? item.glyph.advanceWidth / item.em : 0.58), 0);
}

/** Letters as one SVG path in a box `size` high for capitals, with its width. Null when the font cannot draw them. */
export async function letterPath(id: FontId, weight: number, text: string, height: number): Promise<{ path: string; width: number } | null> {
  const list = await glyphs(id, weight, text);
  if (!list.length || list.some((item) => !item)) return null;
  let x = 0; let left = Infinity; let right = -Infinity; let top = -Infinity;
  const parts = list.map((item) => {
    const { glyph, em } = item!; const at = x; const box = glyph.path.bbox;
    left = Math.min(left, at + box.minX / em); right = Math.max(right, at + box.maxX / em); top = Math.max(top, box.maxY / em); x += glyph.advanceWidth / em;
    return { d: glyph.path.toSVG(), em, at };
  });
  const scale = height / top;
  const f = (value: number) => Math.round(value * 1000) / 1000;
  return { path: parts.map((part) => `<path transform="matrix(${f(scale / part.em * 1000) / 1000} 0 0 ${-f(scale / part.em * 1000) / 1000} ${f((part.at - left) * scale)} ${f(height)})" d="${part.d}"/>`).join(""), width: f((right - left) * scale) };
}
