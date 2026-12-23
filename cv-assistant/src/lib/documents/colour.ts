import { table } from "./table";
// Colour helpers. Client-safe.
export type Rgb = [number, number, number];

const NAMED: Record<string, string> = table({
  navy: "#1b2a4e", "navy blue": "#1b2a4e", "dark blue": "#1c3d6e", blue: "#1f5fa8", "royal blue": "#2450b8", "light blue": "#3f7fb5", "sky blue": "#2f7fae", teal: "#0f6b6b", turquoise: "#0e7c7b",
  green: "#22693f", "dark green": "#1e4d36", "forest green": "#1f4f35", emerald: "#0b6e4f", olive: "#5c6126", sage: "#5a7359", red: "#b3202c", crimson: "#9b1b30", burgundy: "#6d1f35", maroon: "#6b1d2a",
  wine: "#6a1b34", rust: "#a4452c", terracotta: "#a4502f", orange: "#b9540f", gold: "#8a6a12", mustard: "#8a6d10", amber: "#9a5b00", yellow: "#f2c230", brown: "#6a4426", purple: "#5b3a8c", plum: "#5b2a52", violet: "#5f3dc4",
  "neon green": "#39ff14", "lime green": "#32cd32", "neon pink": "#ff2d95", "hot pink": "#e0218a", "neon blue": "#19a7ff", "electric blue": "#0a5cff", "neon orange": "#ff6a13", "neon yellow": "#e6ff00",
  lavender: "#7a6bb0", pink: "#b03a6b", magenta: "#a21a68", black: "#111111", charcoal: "#33383f", grey: "#565d66", gray: "#565d66", "dark grey": "#3a3f46", "dark gray": "#3a3f46", slate: "#40516a", "slate blue": "#40516a", indigo: "#34378b", coral: "#c04a35", copper: "#99552b",
});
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

/** White where large letters can carry it, because people picture white on a strong colour. */
export const onColourLarge = (hex: string, ink: string): string => (contrast([255, 255, 255], toRgb(hex)) >= 3.05 ? "#ffffff" : onColour(hex, ink));

const isYellow = (hex: string): boolean => {
  const [r, g, b] = toRgb(hex);
  return contrast([255, 255, 255], [r, g, b]) < 3.2 && r > b * 1.8 && g > b * 1.6 && g > r * 0.68;
};

/** The fill, darkened a little when white text was asked for on it. A pale fill is left alone, since darkening it would be another colour,
 * and so is yellow, which turns brown: it carries dark text instead. */
export function fillFor(hex: string, text: string): string {
  if (contrast([255, 255, 255], toRgb(text)) > 1.3 || contrast([255, 255, 255], toRgb(hex)) < 2 || isYellow(hex)) return hex;
  return readable(hex, "#ffffff", 4.7);
}

/**
 * The far end of a fade, moved towards its start until one text colour can be read across all of it. No colour of text can be read on both
 * yellow and navy.
 */
export function fadeFor(start: string, end: string, ink: string): string {
  const works = (other: string) => ["#ffffff", ink, "#000000"].some((text) => Math.min(contrast(toRgb(text), toRgb(start)), contrast(toRgb(text), toRgb(other))) >= 5.2);
  for (let share = 0; share < 1; share += 0.08) { const mixed = blend(end, start, share); if (works(mixed)) return mixed; }
  return start;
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

/** The same hue, moved away from the background until text in it can be read: darker on paper, lighter on a dark panel. */
export function legible(hex: string, background: string, ratio = 4.6): string {
  const back = toRgb(background);
  if (contrast(toRgb(hex), back) >= ratio) return hex;
  const darkSide = contrast([255, 255, 255], back) >= contrast([0, 0, 0], back);
  let rgb = toRgb(hex);
  for (let i = 0; i < 80 && contrast(rgb, back) < ratio; i += 1) rgb = rgb.map((value) => (darkSide ? value + (255 - value) * 0.06 : value * 0.94)) as Rgb;
  return contrast(rgb, back) >= ratio ? toHex(rgb) : darkSide ? "#ffffff" : "#000000";
}

/** The colour moved until it can be read on every one of these backgrounds, or black or white when no shade of it can. */
export function legibleOnAll(hex: string, backgrounds: string[], ratio = 4.6): string {
  const least = (value: string) => Math.min(...backgrounds.map((back) => contrast(toRgb(value), toRgb(back))));
  if (least(hex) >= ratio) return hex;
  const tries = [...backgrounds.map((back) => legible(hex, back, ratio)), ...["#000000", "#ffffff"].flatMap((end) => [0.4, 0.6, 0.8, 0.9].map((share) => blend(hex, end, share)))];
  return tries.find((value) => least(value) >= ratio) ?? (least("#000000") >= least("#ffffff") ? "#000000" : "#ffffff");
}

/** A blend of two colours. */
export const blend = (a: string, b: string, share: number): string => { const [x, y] = [toRgb(a), toRgb(b)]; return toHex(x.map((value, i) => value * (1 - share) + y[i] * share) as Rgb); };

function hsl(hex: string): [number, number, number] {
  const [r, g, b] = toRgb(hex).map((value) => value / 255);
  const [high, low] = [Math.max(r, g, b), Math.min(r, g, b)];
  const light = (high + low) / 2;
  if (high === low) return [0, 0, light];
  const d = high - low;
  const hue = high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, d / (1 - Math.abs(2 * light - 1)), light];
}
/** The same family: red and dark red, but not red and orange. Near-greys match each other by lightness. */
export function sameFamily(a: string, b: string): boolean {
  const [x, y] = [hsl(a), hsl(b)];
  const grey = (value: [number, number, number]) => value[1] < 0.14 || value[2] < 0.06 || value[2] > 0.95;
  if (grey(x) || grey(y)) return grey(x) && grey(y) && Math.abs(x[2] - y[2]) < 0.22;
  const turn = Math.abs(x[0] - y[0]);
  return Math.min(turn, 360 - turn) < 26;
}
/** The new colour as light or dark as the one it replaces. */
export function shadeLike(old: string, next: string): string {
  const [h, s] = hsl(next);
  const l = hsl(old)[2];
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const rgb = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h / 60) % 6];
  return `#${rgb.map((value) => Math.round((value + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}
