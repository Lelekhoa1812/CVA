// Colour helpers. Client-safe.
export type Rgb = [number, number, number];

const NAMED: Record<string, string> = {
  navy: "#1b2a4e", "navy blue": "#1b2a4e", "dark blue": "#1c3d6e", blue: "#1f5fa8", "royal blue": "#2450b8", "light blue": "#3f7fb5", "sky blue": "#2f7fae", teal: "#0f6b6b", turquoise: "#0e7c7b",
  green: "#22693f", "dark green": "#1e4d36", "forest green": "#1f4f35", emerald: "#0b6e4f", olive: "#5c6126", sage: "#5a7359", red: "#b3202c", crimson: "#9b1b30", burgundy: "#6d1f35", maroon: "#6b1d2a",
  wine: "#6a1b34", rust: "#a4452c", terracotta: "#a4502f", orange: "#b9540f", gold: "#8a6a12", mustard: "#8a6d10", yellow: "#f2c230", brown: "#6a4426", purple: "#5b3a8c", plum: "#5b2a52", violet: "#5f3dc4",
  lavender: "#7a6bb0", pink: "#b03a6b", magenta: "#a21a68", black: "#111111", charcoal: "#33383f", grey: "#565d66", gray: "#565d66", "dark grey": "#3a3f46", "dark gray": "#3a3f46", slate: "#40516a", "slate blue": "#40516a", indigo: "#34378b", coral: "#c04a35", copper: "#99552b",
};
export const COLOUR_NAMES = Object.keys(NAMED).sort((a, b) => b.length - a.length);

export function parseColour(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  if (NAMED[text]) return NAMED[text];
  const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (!hex) return null;
  return hex[1].length === 3 ? `#${[...hex[1]].map((char) => char + char).join("")}` : text;
}

export const toRgb = (hex: string): Rgb => [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((value) => Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, "0")).join("")}`;

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((value) => { const c = value / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The same hue, darkened until text in it can be read on the background. */
export function readable(hex: string, background = "#ffffff", ratio = 4.6): string {
  let rgb = toRgb(hex);
  const back = toRgb(background);
  for (let i = 0; i < 60 && contrast(rgb, back) < ratio; i += 1) rgb = rgb.map((value) => value * 0.95) as Rgb;
  return toHex(rgb);
}

export function onColour(hex: string, ink: string): string {
  return contrast(toRgb("#ffffff"), toRgb(hex)) >= 4.5 ? "#ffffff" : contrast(toRgb(ink), toRgb(hex)) >= 4.5 ? ink : "#000000";
}

/** A very light wash of a colour, for backgrounds behind dark text. */
export function tintOf(hex: string, amount = 0.08): string {
  return toHex(toRgb(hex).map((value) => 255 - (255 - value) * amount) as Rgb);
}

/** True when two colours belong to the same family, used to check that a request such as "navy headings" was followed. */
export function similar(a: string, b: string): boolean {
  const [x, y] = [toRgb(a), toRgb(b)];
  if (Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) >= 70) return false;
  // Dark colours sit close together by distance alone: deep green is not navy. Colours with a hue must share it.
  const spread = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);
  const hue = ([r, g, b]: number[]) => (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 180) / Math.PI;
  const grey = [spread(x) < 18, spread(y) < 18];
  if (grey[0] || grey[1]) return grey[0] && grey[1];
  const turn = Math.abs(hue(x) - hue(y));
  return Math.min(turn, 360 - turn) < 25;
}
