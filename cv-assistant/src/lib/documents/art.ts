import type { BlockType, Shape } from "./layout";
import type { ContactField } from "./types";

// Everything drawn rather than written. Shapes go into one vector picture set as the page background: it reaches the paper edge, repeats on every
// page, never moves the text and adds no letters for software to misread.

const f = (value: number) => Math.round(value * 100) / 100;

/** A shape in millimetres from the top left of the sheet. */
export function drawShape(shape: Shape, page: readonly [number, number], colour: (value: string) => string): string {
  const { w, h } = shape;
  const x = shape.from.endsWith("right") ? page[0] - shape.x - w : shape.x;
  // Bars that run off the sheet look cut off, so a barcode keeps clear of the edge.
  const clear = shape.kind === "barcode" ? Math.max(8, shape.y) : shape.y;
  const y = shape.from.startsWith("bottom") ? page[1] - clear - h : clear;
  const fill = colour(shape.colour);
  const turn = shape.rotate ? ` transform="rotate(${shape.rotate} ${f(x + w / 2)} ${f(y + h / 2)})"` : "";
  const line = shape.thickness ?? 0.4;
  const rect = (a: number, b: number, c: number, d: number, extra = "") => `<rect x="${f(a)}" y="${f(b)}" width="${f(c)}" height="${f(d)}"${extra}/>`;
  const inner = (): string => {
    switch (shape.kind) {
      case "grid": { const step = 10; const thin = Math.min(0.3, Math.max(0.2, shape.thickness ?? 0.2)); const list: string[] = []; for (let a = 0; a <= w + 0.01; a += step) list.push(rect(x + a, y, thin, h)); for (let b = 0; b <= h + 0.01; b += step) list.push(rect(x, y + b, w, thin)); return `<g opacity=".75">${list.join("")}</g>`; }
      case "rect": return rect(x, y, w, h, shape.radius ? ` rx="${shape.radius}"` : "");
      case "circle": return `<ellipse cx="${f(x + w / 2)}" cy="${f(y + h / 2)}" rx="${f(w / 2)}" ry="${f(h / 2)}"/>`;
      case "ring": return `<ellipse cx="${f(x + w / 2)}" cy="${f(y + h / 2)}" rx="${f(w / 2)}" ry="${f(h / 2)}" fill="none" stroke="${fill}" stroke-width="${shape.thickness ?? 2}"/>`;
      case "semicircle": return `<path d="M${f(x)} ${f(y + h)}A${f(w / 2)} ${f(h)} 0 0 1 ${f(x + w)} ${f(y + h)}Z"/>`;
      case "quarter": return `<path d="M${f(x)} ${f(y)}H${f(x + w)}A${f(w)} ${f(h)} 0 0 1 ${f(x)} ${f(y + h)}Z"/>`;
      case "triangle": return `<path d="M${f(x)} ${f(y + h)}L${f(x + w / 2)} ${f(y)}L${f(x + w)} ${f(y + h)}Z"/>`;
      case "polygon": return `<path d="M${shape.points!.map(([a, b]) => `${f(a)} ${f(b)}`).join("L")}Z"/>`;
      case "wave": { const up = shape.from.startsWith("bottom"); const flat = up ? y + h : y; const mid = up ? y + h * 0.35 : y + h * 0.65; const swing = h * 0.7; return `<path d="M${f(x)} ${f(flat)}V${f(mid)}C${f(x + w * 0.25)} ${f(mid + swing)} ${f(x + w * 0.3)} ${f(mid - swing)} ${f(x + w * 0.55)} ${f(mid)}S${f(x + w * 0.85)} ${f(mid + swing)} ${f(x + w)} ${f(mid - h * 0.1)}V${f(flat)}Z"/>`; }
      case "line": return h > w ? rect(x, y, line, h) : rect(x, y, w, line);
      case "stripes": { const step = Math.max(1.2, (shape.thickness ?? 1.5) * 2); const across = w >= h; return Array.from({ length: Math.min(60, Math.floor((across ? h : w) / step) + 1) }, (_, i) => (across ? rect(x, y + i * step, w, step / 2) : rect(x + i * step, y, step / 2, h))).join(""); }
      case "dots": { const step = Math.max(3, Math.min(w, h) / 6); const list: string[] = []; for (let a = 0; a <= w && list.length < 400; a += step) for (let b = 0; b <= h; b += step) list.push(`<circle cx="${f(x + a)}" cy="${f(y + b)}" r="${shape.thickness ?? 0.55}"/>`); return list.join(""); }
      case "frame": return rect(x, y, w, h, ` fill="none" stroke="${fill}" stroke-width="${line}"${shape.radius ? ` rx="${shape.radius}"` : ""}`);
      case "barcode": { const list: string[] = []; let at = 0; for (let i = 0; at < w && i < 160; i += 1) { const bar = [0.35, 0.7, 0.35, 1.05, 0.35, 0.7][(i * 7 + (i >> 2)) % 6]; const gap = [0.35, 0.7, 0.35, 0.35, 1.05][(i * 5 + (i >> 1)) % 5]; if (at + bar <= w) list.push(rect(x + at, y, bar, h)); at += bar + gap; } return list.join(""); }
    }
  };
  return `<g fill="${fill}"${turn}>${inner()}</g>`;
}

const ICONS: Record<string, string> = {
  email: '<rect x="2.5" y="5" width="19" height="14" rx="1.6"/><path d="M3 6.5l9 6.8 9-6.8"/>', phone: '<path d="M7 3H4.2C3.5 3 3 3.6 3 4.3 3.6 13.400 10.600 20.400 19.700 21c.7 0 1.300-.5 1.300-1.200V17l-4.500-1.800-2 2.300c-3-1.400-5.600-4-7-7l2.300-2z"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>', linkedin: '<rect x="3" y="3" width="18" height="18" rx="2.500"/><path d="M7.500 10.500v6.500M7.500 7v.2M11.500 17v-6.500M11.500 13.500c0-4 5-4 5 0V17"/>',
  summary: '<circle cx="12" cy="8" r="4.200"/><path d="M4 21c0-9 16-9 16 0"/>', experience: '<rect x="3" y="7" width="18" height="13" rx="1.600"/><path d="M8.500 7V4h7v3M3 12.500h18"/>', projects: '<path d="M3 6h6.500l2 2.500H21V19H3z"/>',
  education: '<path d="M12 5L2 10l10 5 10-5z"/><path d="M6 12.500V18c3 2.500 9 2.500 12 0v-5.500"/>', skills: '<path d="M12 3l2.600 6 6.400.500-4.900 4.200 1.500 6.300L12 16.600 6.400 20l1.500-6.300L3 9.500 9.400 9z"/>', languages: '<path d="M3 4.500h18v12H11l-5 4v-4H3z"/>', stats: '<path d="M5 20V12M12 20V5M19 20V9"/>',
};
/** Simple line pictures drawn for this app. They are hidden from software, which reads the words beside them. */
export function icon(name: ContactField | BlockType): string {
  return ICONS[name] ? `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${ICONS[name]}</svg>` : "";
}

/** One picture for the whole sheet. A millimetre of overlap on each side hides the sliver left by rounding. */
export function pageLayer(shapes: string, page: readonly [number, number], margin: { top: number; left: number }): string {
  if (!shapes) return "background:none";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${page[0] + 2} ${page[1] + 2}" width="${page[0] + 2}mm" height="${page[1] + 2}mm">${shapes}</svg>`;
  return `background:url("data:image/svg+xml,${encodeURIComponent(svg)}") ${f(-margin.left - 1)}mm ${f(-margin.top - 1)}mm/${page[0] + 2}mm ${page[1] + 2}mm no-repeat`;
}
