// Fonts we can embed. All are under the SIL Open Font Licence. Client-safe: names only, no files.
export type FontId =
  | "gelasio" | "tinos" | "arimo" | "carlito" | "eb-garamond" | "source-serif-4" | "source-sans-3" | "ibm-plex-sans" | "ibm-plex-mono" | "lora" | "fraunces"
  | "libre-franklin" | "lato" | "merriweather" | "montserrat" | "roboto";

type FontInfo = { family: string; generic: "serif" | "sans-serif" | "monospace"; aliases: string[]; vietnamese: boolean; feel: string; displayOnly?: boolean };

export const FONTS: Record<FontId, FontInfo> = {
  gelasio: { family: "Gelasio", generic: "serif", aliases: ["georgia"], vietnamese: true, feel: "sturdy bookish serif with Georgia's proportions" },
  tinos: { family: "Tinos", generic: "serif", aliases: ["times", "times new roman", "liberation serif"], vietnamese: true, feel: "traditional, same proportions as Times New Roman" },
  "eb-garamond": { family: "EB Garamond", generic: "serif", aliases: ["garamond", "adobe garamond"], vietnamese: true, feel: "elegant old-style serif, looks small so use 11 to 12 pt" },
  "source-serif-4": { family: "Source Serif 4", generic: "serif", aliases: ["source serif", "source serif pro", "cambria", "palatino", "baskerville", "book antiqua"], vietnamese: true, feel: "clear modern text serif" },
  lora: { family: "Lora", generic: "serif", aliases: ["bodoni", "didot"], vietnamese: true, feel: "warm contemporary serif with calligraphic curves" },
  merriweather: { family: "Merriweather", generic: "serif", aliases: ["charter"], vietnamese: true, feel: "wide readable serif, looks large so use 9.5 to 10 pt" },
  fraunces: { family: "Fraunces", generic: "serif", aliases: ["playfair", "playfair display", "recoleta", "cooper"], vietnamese: true, feel: "expressive display serif for names and headings", displayOnly: true },
  arimo: { family: "Arimo", generic: "sans-serif", aliases: ["arial", "helvetica", "helvetica neue", "liberation sans"], vietnamese: true, feel: "neutral, same proportions as Arial" },
  carlito: { family: "Carlito", generic: "sans-serif", aliases: ["calibri"], vietnamese: true, feel: "soft and compact, same proportions as Calibri" },
  "source-sans-3": { family: "Source Sans 3", generic: "sans-serif", aliases: ["source sans", "source sans pro", "open sans", "segoe ui", "tahoma", "verdana", "noto sans"], vietnamese: true, feel: "quiet, very readable humanist sans" },
  "ibm-plex-sans": { family: "IBM Plex Sans", generic: "sans-serif", aliases: ["plex", "ibm plex", "inter", "sf pro"], vietnamese: true, feel: "crisp engineered sans" },
  "libre-franklin": { family: "Libre Franklin", generic: "sans-serif", aliases: ["franklin", "franklin gothic", "public sans", "work sans"], vietnamese: true, feel: "confident American gothic, strong in bold headings" },
  lato: { family: "Lato", generic: "sans-serif", aliases: ["gill sans", "optima"], vietnamese: false, feel: "friendly rounded sans" },
  montserrat: { family: "Montserrat", generic: "sans-serif", aliases: ["gotham", "futura", "avenir", "proxima nova", "poppins", "century gothic", "manrope"], vietnamese: true, feel: "wide geometric sans, best for headings", displayOnly: true },
  roboto: { family: "Roboto", generic: "sans-serif", aliases: [], vietnamese: true, feel: "plain mechanical sans" },
  "ibm-plex-mono": { family: "IBM Plex Mono", generic: "monospace", aliases: ["mono", "monospace", "courier", "courier new", "consolas", "menlo", "jetbrains mono", "fira code"], vietnamese: true, feel: "typewriter feel for labels and dates", displayOnly: true },
};

export const FONT_IDS = Object.keys(FONTS) as FontId[];
const clean = (value: string) => value.toLowerCase().replace(/["']/g, "").replace(/\s+/g, " ").trim();

/** Finds the font for a name a person or model wrote. `exact` is false when we use a stand-in. */
export function findFont(name: string): { id: FontId; exact: boolean } | null {
  const wanted = clean(name);
  if (!wanted) return null;
  for (const id of FONT_IDS) if (id === wanted || clean(FONTS[id].family) === wanted) return { id, exact: true };
  for (const id of FONT_IDS) if (FONTS[id].aliases.includes(wanted)) return { id, exact: false };
  return null;
}

export function fontStack(id: FontId): string {
  return `"${FONTS[id].family}", "Document Fallback", ${FONTS[id].generic}`;
}

/** Every font name we recognise in a sentence, longest first, so "times new roman" wins over "times". */
export const FONT_NAMES: Array<{ name: string; id: FontId; exact: boolean }> = FONT_IDS.flatMap((id) => [
  { name: clean(FONTS[id].family), id, exact: true }, ...FONTS[id].aliases.map((name) => ({ name, id, exact: false })),
]).sort((a, b) => b.name.length - a.name.length);
