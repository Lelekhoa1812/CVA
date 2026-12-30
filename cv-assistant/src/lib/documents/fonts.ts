import { readFile } from "node:fs/promises";
import path from "node:path";
import { FONTS, type FontId } from "./font-catalog";
import { DOCUMENT_PACKAGES, faceFor, packagesFor, scriptCovers, type ScriptWeight } from "@/lib/resume/script-fonts";

// Motivation vs Logic:
// Motivation: the renderer has no network and Vercel has almost no fonts installed, so a font named in CSS would silently become another one.
// Logic: every font is embedded from its package as a data: URI, only for the scripts the text needs. Letters no bundled font can draw are
// reported before rendering instead of being printed as boxes. Chinese, Japanese, Korean, Arabic, Hebrew and emoji come from the Noto subsets
// in script-fonts.ts, each subset embedded with the exact characters it draws and named "Document Script" in the font stack.

const ROOT = path.join(process.cwd(), "node_modules", "@fontsource");
const FALLBACK = path.join(process.cwd(), "public", "fonts");
const LATIN_EXT = /[\u0100-\u02BA\u02BD-\u02C5\u02C7-\u02CC\u02CE-\u02D7\u02DD-\u02FF\u1D00-\u1DBF\u1E00-\u1E9F\u1EF2-\u1EFF\u2020\u20A0-\u20AB\u20AD-\u20C0\u2113\uA720-\uA7FF]/;
const VIETNAMESE = /[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u0300\u0301\u0303\u0309\u0323\u1EA0-\u1EF9\u20AB]/;
const RANGES = {
  latin: "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD",
  "latin-ext": "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF",
  vietnamese: "U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB",
} as const;
const COVERED = /[\u0000-\u024F\u02B0-\u02FF\u0300-\u036F\u1E00-\u1EFF\u2000-\u206F\u20A0-\u20C0\u2113\u2122\u2191\u2193\u2212\u2215]/;
/** Greek and Cyrillic come from the bundled Noto Sans. */
const FALLBACK_COVERS = /[\u0370-\u052F\u1F00-\u1FFF\u2190-\u21FF\u2200-\u22FF\u25A0-\u25FF\u2010-\u2046]/;

const cache = new Map<string, Promise<string>>();
function base64(file: string): Promise<string> {
  let hit = cache.get(file);
  if (!hit) {
    hit = readFile(file).then((bytes) => bytes.toString("base64"));
    hit.catch(() => cache.delete(file));
    cache.set(file, hit);
  }
  return hit;
}

/** Swaps a font that cannot draw Vietnamese for one that can. */
export function fontFor(id: FontId, text: string): FontId {
  return VIETNAMESE.test(text) && !FONTS[id].vietnamese ? "source-sans-3" : id;
}

/** Characters none of the embedded fonts can draw. */
export function undrawable(text: string): string[] {
  const packages = packagesFor(text, DOCUMENT_PACKAGES);
  return [...new Set([...text])].filter((char) => char.trim() && !COVERED.test(char) && !FALLBACK_COVERS.test(char) && !scriptCovers(char, packages));
}

/** Subsets for the characters the Latin and Cyrillic fonts cannot draw, one face per subset and weight, each holding only the characters it draws. */
async function scriptFaces(text: string): Promise<string[]> {
  const chars = [...new Set([...text])].filter((char) => char.trim() && !COVERED.test(char) && !FALLBACK_COVERS.test(char));
  if (!chars.length) return [];
  const packages = packagesFor(text, DOCUMENT_PACKAGES);
  const faces: string[] = [];
  for (const weight of [400, 700] as ScriptWeight[]) {
    const byFile = new Map<string, Set<number>>();
    for (const char of chars) {
      const face = faceFor(char, weight, packages);
      if (!face) continue;
      const codes = byFile.get(face.file) ?? new Set<number>();
      codes.add(char.codePointAt(0) ?? 0);
      byFile.set(face.file, codes);
    }
    for (const [file, codes] of byFile) {
      const ranges = [...codes].sort((a, b) => a - b).map((code) => `U+${code.toString(16).toUpperCase()}`).join(",");
      faces.push(`@font-face{font-family:"Document Script";font-weight:${weight};src:url(data:font/woff2;base64,${await base64(file)}) format("woff2");unicode-range:${ranges}}`);
    }
  }
  return faces;
}

export async function fontFaces(ids: FontId[], text: string): Promise<string> {
  const subsets: Array<keyof typeof RANGES> = ["latin"];
  if (LATIN_EXT.test(text)) subsets.push("latin-ext");
  if (VIETNAMESE.test(text)) subsets.push("vietnamese");
  const faces: string[] = [];
  for (const id of new Set(ids)) {
    const weights = FONTS[id].regularOnly ? [400] : id === "carlito" || id === "lato" ? [400, 700] : [400, 600, 700];
    for (const subset of subsets) {
      if (subset === "vietnamese" && !FONTS[id].vietnamese) continue;
      for (const [weight, style] of [...weights.map((value) => [value, "normal"] as const), [400, "italic"] as const]) {
        const file = path.join(ROOT, id, "files", `${id}-${subset}-${weight}-${style}.woff2`);
        const data = await base64(file).catch(() => null);
        if (!data) {
          if (subset === "latin" && weight === 400 && style === "normal") throw new Error(`Font files for ${FONTS[id].family} are missing`);
          continue;
        }
        faces.push(`@font-face{font-family:"${FONTS[id].family}";font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2");unicode-range:${RANGES[subset]}}`);
      }
    }
  }
  if ([...text].some((char) => char.trim() && !COVERED.test(char))) {
    for (const [weight, name] of [[400, "NotoSans-Regular.ttf"], [700, "NotoSans-Bold.ttf"]] as const) {
      faces.push(`@font-face{font-family:"Document Fallback";font-weight:${weight};src:url(data:font/ttf;base64,${await base64(path.join(FALLBACK, name))}) format("truetype")}`);
    }
  }
  faces.push(...(await scriptFaces(text)));
  return faces.join("\n");
}
