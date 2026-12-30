import { drawShape, icon, pageLayer } from "./art";
import { blend, contrast, fadeFor, fillFor, legible, legibleOnAll, onColourLarge, tintOf, toRgb } from "./colour";
import { FONTS, fontStack, type FontId } from "./font-catalog";
import { isGroup, mainColumn, type Block, type Box, type Column, type Group, type Layout, type Shape, withoutEmpty } from "./layout";
import { headingWord } from "./heading-words";
import { letterPath, textWidth } from "./text-width";
import type { Expected, PageParts } from "./bind";
import { MIN_CONTACT_PT, SECTION_IDS, type DesignParams, type SectionId } from "./types";

// Motivation vs Logic:
// Motivation: a plan says what goes where; the page must still print cleanly for any name, any amount of text and any colour.
// Logic: every column has a known width in millimetres, so names, contact lines and dates are sized before printing. Text colours come from the
// surface they sit on. Columns are written main column first and placed by grid, so software reads the career before the side notes.

const MM = 72 / 25.4;
const f = (value: number) => String(Math.round(value * 100) / 100);
const esc = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Signs in a style sheet, never inside the text software reads. */
const sign = (value: string) => `'${[...value].map((char) => (char === " " ? "\\a0 " : `\\${char.codePointAt(0)!.toString(16)} `)).join("")}'`;
const rgb = (hex: string) => `rgb(${toRgb(hex).join(",")})`;

export type Composed = {
  body: string; css: string; expected: Expected[]; fonts: FontId[];
  /** Printed in the margin of every page, so it is not part of the text that is compared. */
  running: { name: string; page: boolean } | null;
  pageCss(panelTop: number): string;
  /** The side panel starts below other rows, so its top must be measured before printing. */
  needsPanelTop: boolean;
};
type Surface = { background: string; second?: string; text?: string; heading?: string };
type Palette = Record<"accent" | "tint" | "ink" | "muted" | "second" | "white", string>;

const LINES = { solid: "solid", dashed: "dashed", dotted: "dotted", double: "double" } as const;

export async function compose(args: { layout: Layout; params: DesignParams; bodyFont: FontId; headingFont: FontId; page: readonly [number, number]; parts: PageParts; level: number }): Promise<Composed> {
  const { params, page, parts, level } = args;
  const layout = withoutEmpty(args.layout, (type) => !(SECTION_IDS as readonly string[]).includes(type) || Boolean(parts.sections[type as SectionId]));
  const palette: Palette = { accent: params.accent, tint: params.tint || tintOf(params.accent), ink: params.ink, muted: params.muted, second: layout.second && !["accent", "tint", "ink", "muted", "second", "white"].includes(layout.second) ? layout.second : blend(params.accent, "#ffffff", 0.45), white: "#ffffff" };
  const colour = (value: string | undefined, fallback = "accent"): string => { const name = value ?? fallback; return name in palette ? palette[name as keyof Palette] : name.startsWith("#") ? name : palette.accent; };
  const filled = (fill: string, text?: string) => fillFor(colour(fill), text ? colour(text) : "#000000");
  const paper = layout.background ? colour(layout.background) : "#ffffff";
  const squeeze = 1 - Math.max(0, level) * 0.045;
  const floor = layout.quality?.marginFloorMm ?? 0;
  const squeezed = {
    top: Math.max(floor, layout.margins.top * squeeze),
    right: Math.max(floor, layout.margins.right),
    bottom: Math.max(floor, Math.max(layout.footer.show === "none" ? 0 : 14, layout.margins.bottom * squeeze)),
    left: Math.max(floor, layout.margins.left),
  };
  const equal = Math.max(floor, Math.max(layout.margins.top, layout.margins.right, layout.margins.bottom, layout.margins.left) * squeeze, layout.footer.show === "none" ? 0 : 14);
  const margin = layout.quality?.equalMargins ? { top: equal, right: equal, bottom: equal, left: equal } : { ...layout.margins, ...squeezed };
  const fonts = new Set<FontId>([args.bodyFont, args.headingFont]);
  const expected: Expected[] = [];
  const surfaces: string[] = [];
  const main = mainColumn(layout, parts.letter ? "letter" : "resume");

  /** A class that carries every text colour for one background. */
  const surface = ({ background, second, text, heading }: Surface): { name: string; attr: string } => {
    const sides = [background, ...(second ? [second] : [])];
    const worst = (value: string) => [...sides].sort((a, b) => contrast(toRgb(value), toRgb(a)) - contrast(toRgb(value), toRgb(b)))[0];
    const on = (value: string, ratio = 4.6) => legibleOnAll(value, sides, ratio);
    const auto = Math.min(...sides.map((item) => contrast([255, 255, 255], toRgb(item)))) > Math.min(...sides.map((item) => contrast(toRgb(params.ink), toRgb(item)))) ? "#ffffff" : params.ink;
    const base = on(text ? colour(text) : auto, 6.5);
    const back = worst(base);
    const dark = contrast([255, 255, 255], toRgb(back)) > 4;
    const chosen = heading ?? layout.headings.colour;
    const accent = on(colour(chosen), 4.6);
    const vars = {
      // A dark colour lightened until it can be read on a dark panel turns grey, so the panel's own text colour is used instead.
      t: base, h: dark && contrast(toRgb(colour(chosen)), toRgb(back)) < 4.6 && contrast(toRgb(params.accent), toRgb(back)) < 4.6 ? base : chosen || !dark ? accent : contrast(toRgb(params.accent), toRgb(back)) > 4.6 ? params.accent : base, m: on(dark ? blend(base, back, 0.18) : palette.muted), a: contrast(toRgb(colour(chosen)), toRgb(back)) >= 2 ? colour(chosen) : base,
      r: dark ? blend(base, back, 0.55) : blend(accent, back, 0.35), c: dark ? (contrast(toRgb(base), toRgb(blend(back, "#ffffff", 0.16))) >= 5 ? blend(back, "#ffffff", 0.16) : blend(back, "#000000", 0.2)) : contrast(toRgb(palette.tint), toRgb(back)) > 1.04 ? palette.tint : blend(back, params.accent, 0.12), b: back,
    };
    const rule = Object.entries({ ...vars, ct: legible(base, vars.c, 5), oa: onColourLarge(vars.a, params.ink) }).map(([key, value]) => `--${key}:${value}`).join(";");
    let index = surfaces.indexOf(rule);
    if (index < 0) index = surfaces.push(rule) - 1;
    return { name: `s${index}`, attr: ` data-surface="${rgb(back)}"` };
  };

  const put = (text: string, role: Expected["role"]) => { expected.push({ text, role }); return `dir="auto" data-role="${role}">${esc(text)}`; };
  const font = (block: Block, fallback: FontId): FontId => { const id = block.font ?? fallback; fonts.add(id); return id; };
  const look = (block: Block) => [block.colour ? "color:var(--own)" : "", block.italic ? "font-style:italic" : "", block.caps ? "text-transform:uppercase;letter-spacing:.05em" : "", block.weight ? `font-weight:${block.weight}` : "", block.align ? `text-align:${block.align}` : ""].filter(Boolean).join(";");
  const own = (block: Block, back: Surface, large = false) => {
    if (!block.colour) return "";
    return `--own:${legibleOnAll(colour(block.colour), [back.background, ...(back.second ? [back.second] : [])], large ? 3.1 : 4.6)};`;
  };

  /** A capital three lines deep needs a paragraph of at least four lines beside it. */
  /** How many lines deep a first letter can be: it needs enough lines of text beside it. */
  const dropCap = async (text: string, width: number): Promise<0 | 2 | 3> => {
    if (width <= 70 || !text) return 0;
    const lines = ((await textWidth(args.bodyFont, 400, text)) * params.size) / Math.min(width * MM, params.size * 44);
    return lines > 2.8 ? 3 : lines > 1.8 ? 2 : 0;
  };
  type Place = { width: number; back: Surface; align?: Column["align"]; narrow: boolean };
  /** The largest size, up to the one asked for, at which every word fits and the text takes few lines. */
  const fitText = async (id: FontId, weight: number, text: string, asked: number, width: number, lines: number, tracking = 0): Promise<number> => {
    const room = width * MM * 0.99;
    const words = text.split(/\s+/);
    const sizes = await Promise.all([...words, " "].map((word) => textWidth(id, weight, word)));
    const at = (index: number) => sizes[index] + words[index].length * tracking;
    // A line may break after a hyphen, so a double surname is measured by its longer half.
    const pieces = await Promise.all(words.flatMap((word) => word.split(/(?<=-)/)).map(async (piece) => (await textWidth(id, weight, piece)) + piece.length * tracking));
    let size = Math.min(asked, room / Math.max(...(lines > 1 ? pieces : words.map((_, i) => at(i)))));
    const count = (points: number) => { let n = 1; let x = 0; words.forEach((_, i) => { const w = at(i) * points; if (x && x + sizes[words.length] * points + w > room) { n += 1; x = w; } else x += (x ? sizes[words.length] * points : 0) + w; }); return n; };
    while (size > 14 && count(size) > lines) size *= 0.96;
    return size;
  };

  const heading = async (id: SectionId, block: Block, place: Place, room = place.width): Promise<string> => {
    if (block.heading === false) return "";
    const h = layout.headings;
    const text = h.language ? headingWord(h.language, id) : parts.sections[id]!.label;
    const also = h.also && h.also !== h.language ? headingWord(h.also, id) : "";
    const symbol = h.icons || block.icons ? icon(id) : "";
    // A section name wider than its column is set smaller, never cut.
    const em = (await textWidth(h.font === "body" ? args.bodyFont : args.headingFont, h.weight >= 600 ? 700 : 400, h.caps ? text.toUpperCase() : text)) + (h.caps ? text.length * 0.06 : 0) + (symbol ? 1.6 : 0) + ((h.before?.length ?? 0) + (h.after?.length ?? 0)) * 0.6 + (["bar", "dot", "box"].includes(h.mark) ? 1.2 : h.mark === "rule-beside" ? 1.6 : 0);
    const fits = (room * MM * 0.98) / (em * params.size);
    const small = fits < h.size * squeeze ? ` style="font-size:${f(Math.max(8.2 / params.size, fits))}em"` : "";
    return `<h2 class="hd ${h.mark}${h.align === "center" || (place.align === "center" && h.align === "left") ? " mid" : h.align === "right" ? " end" : ""}"${small}>${symbol}<span ${put(text, "heading")}</span>${also ? ` <small class="al" ${put(`(${also})`, "fact")}</small>` : ""}</h2>`;
  };

  const entries = async (id: "experience" | "projects" | "education", block: Block, place: Place): Promise<string> => {
    const items = parts.sections[id]!.items!;
    const columns = place.width < 95 ? 1 : Math.min(2, block.columns ?? 1);
    const each = (place.width - (columns - 1) * 7) / columns;
    const longest = Math.max(0, ...(await Promise.all(items.map(async (item) => (item.dates ? await textWidth(args.bodyFont, 400, item.dates) : 0)))));
    const gutter = Math.min(34, (longest * params.size * 0.95) / MM + 1.5);
    const mid = (block.align ?? place.align) === "center";
    let dates = block.dates ?? (mid ? "under" : "right");
    if (each < 78 && dates !== "under") dates = "under";
    const centre = mid ? " mid" : "";
    const html = items.map((item) => {
      const title = `<h3 class="ti" ${put(item.title, "title")}</h3>`;
      const org = item.org ? `<p class="og" ${put(item.org, "fact")}</p>` : "";
      const meta = item.dates || item.location ? `<div class="me">${item.dates ? `<p class="da" ${put(item.dates, "fact")}</p>` : ""}${item.location ? `<p class="lo" ${put(item.location, "fact")}</p>` : ""}</div>` : "";
      const bullets = item.bullets.length ? `<ul class="bu">${item.bullets.map((text) => `<li ${put(text, "wording")}</li>`).join("\n")}</ul>` : "";
      const style = dates === "left" ? ` style="--gutter:${f(gutter)}mm;grid-template-columns:${f(gutter)}mm minmax(0,1fr)"` : dates === "margin" ? ` style="grid-template-columns:minmax(0,1fr) ${f(gutter)}mm"` : "";
      return `<article class="en ${dates}${centre}"${style}><div class="wh">${title}\n${org}</div>\n${meta}\n${bullets}</article>`;
    }).join("\n");
    return `<div class="es ${block.style ?? "plain"}"${columns > 1 ? ' style="columns:2;column-gap:7mm"' : ""}>${html}</div>`;
  };

  const skills = async (block: Block, place: Place): Promise<string> => {
    const groups = parts.sections.skills!.groups!;
    const style = block.style ?? (place.width < 75 ? "list" : "text");
    let columns = Math.min(block.columns ?? 1, Math.max(1, Math.floor(place.width / 24)));
    const own = (parts.sections.skills!.label ?? "").toLowerCase();
    const label = (text: string) => (text && !(groups.length === 1 && text.toLowerCase() === own) ? `<p class="gl" ${put(text, "fact")}</p>` : "");
    if (style === "text") return groups.map((group) => `<p class="gr">${group.label && !(groups.length === 1 && group.label.toLowerCase() === own) ? `<b class="gl" ${put(group.label, "fact")}</b> ` : ""}<span ${put(group.items.join(", "), "wording")}</span></p>`).join("\n");
    if (style === "groups") columns = Math.min(columns, groups.length);
    if (style === "groups") return `<div class="gs"${columns > 1 ? ` style="display:grid;grid-template-columns:repeat(${columns},minmax(0,1fr));column-gap:6mm"` : ""}>${groups.map((group) => `<div class="gr">${label(group.label)}<p ${put(group.items.join(", "), "wording")}</p></div>`).join("\n")}</div>`;
    const longest = Math.max(...(await Promise.all(groups.flatMap((group) => group.items).map((item) => textWidth(args.bodyFont, 400, item))))) * params.size / MM + (style === "chips" ? 6 : 3);
    while (columns > 1 && (place.width - (columns - 1) * 2.5) / columns < Math.min(longest, 30)) columns -= 1;
    const grid = columns > 1 ? ` style="display:grid;grid-template-columns:repeat(${columns},minmax(0,1fr));gap:${style === "chips" ? "1.8mm 2.5mm" : ".6mm 5mm"}"` : "";
    return groups.map((group) => `<div class="gr">${label(group.label)}<ul class="${style}${columns > 1 ? " grid" : ""}"${grid}>${group.items.map((item) => `<li ${put(item, "wording")}</li>`).join("\n")}</ul></div>`).join("\n");
  };

  const section = async (id: SectionId, block: Block, place: Place): Promise<string> => {
    const view = parts.sections[id];
    if (!view) return "";
    const rail = layout.headings.place === "left" && place.width > 110 && block.heading !== false;
    const inner = rail ? { ...place, width: place.width - layout.headings.rail - 5 } : place;
    const head = await heading(id, block, place, rail ? layout.headings.rail : place.width);
    let body = "";
    if (id === "languages" && (block.style === "list" || block.style === "chips")) {
      const items = (view.text ?? "").split(/\s*[,;|]\s*/).filter(Boolean);
      body = `<ul class="${block.style}">${items.map((item) => `<li ${put(item, "wording")}</li>`).join("\n")}</ul>`;
    } else if (id === "summary" || id === "languages") body = `<p class="pr${block.style === "lead" ? " lead" : ""}" style="${block.size && id === "summary" ? `font-size:${block.size}em;` : ""}${(block.columns ?? 1) > 1 && inner.width > 95 ? `columns:${block.columns};column-gap:7mm;` : ""}" ${put(view.text!, "wording")}</p>`;
    else if (id === "skills") body = await skills(block, inner);
    else body = await entries(id, block, inner);
    return `<section class="se${rail ? " rail" : ""} ${id}">${head}\n<div class="bo">${body}</div></section>`;
  };

  const drawBlock = async (block: Block, place: Place, first: boolean): Promise<string> => {
    const back = place.back.background;
    const wrap = (inner: string, name: string, style = "", large = false) => (inner ? `<div class="bl ${name}${first ? " first" : ""}" style="${own(block, place.back, large)}${look(block)}${style ? `;${style}` : ""}">${inner}</div>` : "");
    switch (block.type) {
      case "name": {
        const id = font(block, args.headingFont);
        const weight = FONTS[id].regularOnly ? 400 : block.weight ?? 700;
        const text = block.caps ? parts.name.toUpperCase() : parts.name;
        const tracking = block.caps ? 0.02 : 0;
        const asked = block.fit ? 200 : (block.size ?? (place.width < 75 ? 22 : 30)) * squeeze;
        // Signs drawn around the name take room on its line, so they are measured with it.
        const size = await fitText(id, weight, `${block.before ?? ""}${text}${block.after ?? ""}`, asked, place.width, block.fit && place.width > 120 ? 1 : place.width < 80 ? 4 : 2, tracking);
        // A double surname stays on one line when there is room for it.
        const whole = (await Promise.all(text.split(/\s+/).map((word) => textWidth(id, weight, word)))).every((wide, i) => (wide + text.split(/\s+/)[i].length * tracking) * size < place.width * MM * 0.98);
        return wrap(`<h1 style="font:${weight} ${f(size)}pt/${/[\u00C0-\u00DD\u0100-\u017F\u1E00-\u1EFF]/.test(text) ? 1.16 : 1.04} ${fontStack(id).replace(/"/g, "'")};letter-spacing:${tracking}em${block.italic ? ";font-style:italic" : ""}" ${whole ? put(parts.name, "name").replace(/>([^<]*)$/, (_, name: string) => `>${name.split(" ").map((word) => (word.includes("-") ? `<span style="white-space:nowrap">${word}</span>` : word)).join(" ")}`) : put(parts.name, "name")}</h1>`, `nm${block.before || block.after ? " sign" : ""}`, `${block.before ? `--before:${sign(block.before)};` : ""}${block.after ? `--after:${sign(block.after)};` : ""}padding-bottom:${f(size > 36 ? size * 0.17 : 0)}pt`, size >= 20);
      }
      case "headline": {
        if (!parts.headline) return "";
        const id = font(block, args.bodyFont);
        return wrap(`<p style="font-family:${fontStack(id).replace(/"/g, "'")};font-size:${f(await fitText(id, block.weight ?? 400, block.caps ? parts.headline.toUpperCase() : parts.headline, (block.size ?? params.size * 1.25) * squeeze, place.width, 3, block.caps ? 0.05 : 0))}pt" ${put(parts.headline, "fact")}</p>`, `hl${block.colour ? "" : " soft"}`);
      }
      case "photo": case "monogram": {
        if (block.type === "photo" && parts.photo) {
          const size = Math.min(block.size ?? 34, place.width) * squeeze;
          const round = block.shape === "square" ? `${block.box?.radius ?? 1.5}mm` : "50%";
          return wrap(`<img class="mono" alt="" src="${parts.photo}" style="width:${f(size)}mm;height:${f(size)}mm;object-fit:cover;object-position:50% 22%;border-radius:${round}${block.box?.border ? `;border:1.2pt solid ${colour(block.box.border)}` : ""}">`, "mo");
        }
        const all = parts.name.split(/[\s,]+/).filter((word) => /\p{L}/u.test(word));
        // "Dr" and "PhD" are not part of anyone's initials.
        const own = all.filter((word) => !/^(?:Dr|Mr|Mrs|Ms|Miss|Mx|Prof|Professor|Sir|Dame|Rev|Hon|PhD|MD|OAM|AM|AO|AC|FCA|CPA|MBA|RN|Jr|Sr|II|III)\.?$/.test(word));
        const words = own.length ? own : all;
        const letters = [words[0], ...(words.length > 1 ? [words[words.length - 1]] : [])].map((word) => word.match(/\p{L}/u)![0].toUpperCase()).join("");
        const size = Math.min(block.size ?? 24, place.width) * squeeze;
        const plain = block.shape === "none";
        const fill = colour(block.box?.fill ?? (plain ? undefined : block.colour), contrast(toRgb(palette.accent), toRgb(back)) > 1.6 ? "accent" : "white");
        const id = font(block, args.headingFont);
        const drawn = (await letterPath(id, block.weight ?? 700, letters, 40)) ?? (await letterPath("source-sans-3", 700, letters, 40));
        if (!drawn) return "";
        const scale = Math.min(1, 66 / drawn.width) * (plain ? 1.5 : 1);
        const ink = plain ? legible(colour(block.colour), back, 3.1) : legible(block.box && block.colour ? colour(block.colour) : onColourLarge(fill, params.ink), fill, 3.05);
        const shape = plain ? "" : block.shape === "circle" ? `<circle cx="50" cy="50" r="50" fill="${fill}"/>` : `<rect width="100" height="100" rx="${block.box?.radius ? Math.min(50, (block.box.radius / size) * 100) : 0}" fill="${fill}"/>`;
        return wrap(`<svg class="mono" viewBox="0 0 100 100" style="width:${f(size)}mm;height:${f(size)}mm" aria-hidden="true">${shape}<g fill="${ink}" transform="translate(${f(50 - (drawn.width * scale) / 2)} ${f(50 - 20 * scale)}) scale(${f(scale)})">${drawn.path}</g></svg>`, "mo");
      }
      case "contact": {
        if (!parts.contacts.length) return "";
        const longest = Math.max(...(await Promise.all(parts.contacts.map((item) => textWidth(args.bodyFont, 400, item.text)))));
        const wished = block.style ?? (place.width < 80 ? "stack" : "line");
        // A label beside the detail goes before the detail itself is squeezed or broken.
        const style = wished === "labelled" && ((place.width - 17) * MM * 0.98) / longest < 8 ? "stack" : wished;
        const names = { email: "Email", phone: "Phone", linkedin: "LinkedIn", website: "Website" };
        const lead = style === "labelled" ? 17 : block.icons ? 6 : 0;
        const wide = Math.min(block.size ?? params.size * 0.97, ((place.width - lead) * MM * 0.98) / longest);
        // Details that almost fit on one line are made a little smaller, so that one of them is not left alone on a second line.
        const together = style === "line" ? (await Promise.all(parts.contacts.map((item) => textWidth(args.bodyFont, 400, item.text)))).reduce((sum, item) => sum + item + (block.icons ? 1.6 : 0), 0) + (parts.contacts.length - 1) * 1.5 : 0;
        const one = together ? (place.width * MM * 0.985) / together : 0;
        // An address broken over two lines is read as two pieces by application software, so it is printed a little smaller first.
        const size = Math.max(MIN_CONTACT_PT, one < wide && one >= wide * 0.86 ? one : wide);
        const breaks = wide < MIN_CONTACT_PT;
        const items = parts.contacts.map((item) => {
          const label = style === "labelled" ? `<span class="cl" ${put(names[item.field], "fact")}</span> ` : "";
          const text = `data-role="contact">${breaks ? esc(item.text).replace(/([@/])/g, "$1<wbr>") : esc(item.text)}`;
          expected.push({ text: item.text, role: "contact" });
          return `<li>${block.icons ? icon(item.field) : ""}${label}${item.href ? `<a href="${esc(item.href)}" ${text}</a>` : `<span ${text}</span>`}</li>`;
        }).join("\n");
        return wrap(`<ul class="${style}${breaks ? "" : " whole"}">${items}</ul>`, "ct", `font-size:${f(size)}pt`);
      }
      case "summary": case "experience": case "projects": case "education": case "skills": case "languages": return wrap(await section(block.type, block, place), "sc");
      case "stats": {
        const items = block.items ?? [];
        const columns = place.width < 60 ? 1 : place.width < 95 ? Math.min(2, items.length) : items.length;
        const each = (place.width - (columns - 1) * 6) / columns - (block.style === "cards" ? 8 : 0);
        const id = font(block, args.headingFont);
        const sizes = await Promise.all(items.map((item) => fitText(id, 700, item.value, (block.size ?? 24) * squeeze, each, 1)));
        return wrap(items.map((item) => `<div class="st"><p class="sv" style="font-family:${fontStack(id).replace(/"/g, "'")};font-size:${f(Math.min(...sizes))}pt" ${put(item.value, "fact")}</p>\n<p class="sl" ${put(item.label, "fact")}</p></div>`).join("\n"), `ss ${block.style ?? "plain"}`, `grid-template-columns:repeat(${columns},minmax(0,1fr))`);
      }
      case "note": return wrap(`<p style="font-size:${f(await fitText(args.bodyFont, block.weight ?? 400, block.caps ? (block.text ?? "").toUpperCase() : block.text ?? "", block.size ?? params.size, place.width, 3, block.caps ? 0.05 : 0))}pt" ${put(block.text ?? "", "fact")}</p>`, "nt");
      case "date": return parts.letter ? wrap(`<p ${put(parts.letter.date, "fact")}</p>`, "le") : "";
      case "recipient": return parts.letter?.recipient.length ? wrap(parts.letter.recipient.map((line) => `<p ${put(line, "fact")}</p>`).join("\n"), "le") : "";
      case "greeting": return parts.letter ? wrap(`<p ${put(parts.letter.greeting, "fact")}</p>`, "le wide") : "";
      case "body": return parts.letter ? wrap(parts.letter.paragraphs.map((text) => `<p class="pa" ${put(text, "wording")}</p>`).join("\n"), `lb${block.style === "dropcap" ? ["", "", " drop two", " drop"][await dropCap(parts.letter.paragraphs[0] ?? "", place.width)] : ""}`) : "";
      case "closing": return parts.letter ? wrap(`<p ${put(parts.letter.closing, "fact")}</p>`, "le wide") : "";
      case "signature": {
        if (!parts.letter) return "";
        const script = block.style === "script" && /^[\u0000-\u024F]+$/.test(parts.name);
        const id = script ? "caveat" : font(block, args.bodyFont);
        fonts.add(id);
        return wrap(`<p style="font-family:${fontStack(id).replace(/"/g, "'")};font-weight:${block.weight ?? 600};font-size:${f(await fitText(id, 600, parts.name, block.size ?? (script ? 27 : params.size * 1.07), place.width, 2))}pt;line-height:1.15" ${put(parts.name, "fact")}</p>`, "sg");
      }
      case "rule": return `<div class="ru${first ? " first" : ""}" style="border-top:${block.size ?? 0.75}pt ${LINES[block.line ?? "solid"]} ${block.colour ? colour(block.colour) : "var(--r)"}"></div>`;
      case "space": return `<div style="height:${f((block.size ?? 5) * squeeze)}mm"></div>`;
    }
  };

  const boxed = async (block: Block, place: Place, first: boolean): Promise<string> => {
    const box: Box | undefined = block.type === "monogram" || block.type === "photo" ? undefined : block.box;
    if (!box) return drawBlock(block, place, first);
    const pad = (box.pad ?? 4.5) * squeeze;
    const back: Surface = { background: box.fill ? colour(box.fill) : place.back.background, second: box.fill ? undefined : place.back.second, text: box.fill ? undefined : place.back.text };
    const style = surface(back);
    // A box in the colour already behind it cannot be seen, so padding its sides would only push the words out of line.
    const unseen = Boolean(box.fill) && !box.border && back.background.toLowerCase() === place.back.background.toLowerCase();
    const side = unseen ? 0 : pad;
    return `<div class="bx ${style.name}${first ? " first" : ""}"${style.attr} style="padding:${f(pad)}mm ${f(side)}mm;${box.fill ? `background-color:${back.background};` : ""}${box.border ? `border:.75pt solid ${colour(box.border)};` : ""}${box.radius ? `border-radius:${box.radius}mm` : ""}">${await drawBlock(block, { ...place, back, width: place.width - side * 2 }, true)}</div>`;
  };

  type Cell = { column: Column; index: number; width: number; inner: number; padLeft: number; padRight: number; back: Surface; filled: boolean };
  /** The narrowest a column may be, in millimetres of text, for what it holds. */
  const LEAST: Partial<Record<Block["type"], number>> = { experience: 54, projects: 50, body: 80, education: 40, summary: 40, contact: 42, name: 40, headline: 34, skills: 34, languages: 34, stats: 34, recipient: 34, signature: 34, greeting: 34 };
  const needed = (column: Column): number => Math.max(12, ...column.blocks.map((item) => (isGroup(item) ? item.columns.reduce((sum, inner) => sum + needed(inner), 0) + 5 * (item.columns.length - 1) : (LEAST[item.type] ?? 12) + (item.box && !["monogram", "photo"].includes(item.type) ? (item.box.pad ?? 4.5) * 2 : 0))));
  /** Works out every width in millimetres. A filled column at the edge of the sheet runs to the paper edge. */
  const measureColumns = (group: Group, width: number, back: Surface, edges: { left: number; right: number } | null): { cells: Cell[]; gaps: number; left: number; right: number } => {
    const n = group.columns.length;
    const full = group.columns.map((column) => Boolean(column.fill));
    // Text beside a filled panel needs air. Only panels may sit close to each other.
    const gap = n > 1 ? Math.max(group.gap ?? 8, full.every(Boolean) ? 0 : full.some(Boolean) ? 8 : 5) : 0;
    const left = edges ? (full[0] ? 0 : edges.left) : 0;
    const right = edges ? (full[n - 1] ? 0 : edges.right) : 0;
    const room = width - left - right - gap * (n - 1);
    const least = Math.min(30, room / n);
    let widths = group.columns.map((column) => column.width ?? 0);
    const open = widths.filter((value) => !value).length;
    const fixed = widths.reduce((sum, value) => sum + value, 0);
    if (open) { const scale = Math.min(1, (room - open * least) / Math.max(1, fixed)); const rest = (room - fixed * scale) / open; widths = widths.map((value) => (value ? value * scale : rest)); } else widths = widths.map((value) => (value * room) / fixed);
    // A column too narrow for its longest words takes room from the others.
    const pads = group.columns.map((_, index) => (full[index] ? (edges && (index === 0 || index === n - 1) ? 18 : 14) : 0));
    const needs = group.columns.map((column, index) => needed(column) + pads[index]);
    const total = needs.reduce((sum, value) => sum + value, 0);
    const floor = needs.map((value) => (total > room ? (value * room) / total : value));
    const short = widths.reduce((sum, value, index) => sum + Math.max(0, floor[index] - value), 0);
    if (short > 0) {
      const spare = widths.reduce((sum, value, index) => sum + Math.max(0, value - floor[index]), 0);
      widths = widths.map((value, index) => (value < floor[index] ? floor[index] : value - (short * (value - floor[index])) / Math.max(spare, 0.001)));
    }
    return {
      left, right, gaps: gap,
      cells: group.columns.map((column, index) => {
        const padLeft = full[index] ? (edges && index === 0 ? Math.min(edges.left, 11) : 7) : 0;
        const padRight = full[index] ? (edges && index === n - 1 ? Math.min(edges.right, 11) : 7) : 0;
        return { column, index, width: widths[index], inner: Math.max(12, widths[index] - padLeft - padRight), padLeft, padRight, filled: full[index], back: column.fill ? { background: filled(column.fill, column.text), text: column.text, heading: column.headingColour } : { ...back, text: column.text ?? back.text, heading: column.headingColour ?? back.heading } };
      }),
    };
  };
  const holds = (column: Column, target: Column | string): boolean => column === target || column.blocks.some((item) => (isGroup(item) ? item.columns.some((inner) => holds(inner, target)) : item.type === target));
  const has = (column: Column): boolean => column.blocks.some((item) => (isGroup(item) ? item.columns.some(has) : true));

  const drawColumn = async (column: Column, place: Place): Promise<string> => {
    const list: string[] = [];
    for (const [index, item] of column.blocks.entries()) {
      const first = index === 0 || (!isGroup(column.blocks[index - 1]) && (column.blocks[index - 1] as Block).type === "space");
      list.push(isGroup(item) ? await drawGroup(item, place, first) : await boxed(item, place, first));
    }
    return list.filter(Boolean).join("\n");
  };
  async function cellsHtml(cells: Cell[], group: Group, align: Column["align"], panels: Set<number>, padY = 0): Promise<string> {
    // The name leads, then the column with the career in it, then the rest.
    const rank = (cell: Cell) => (holds(cell.column, main) ? 0 : 1) - (holds(cell.column, "name") ? 2 : 0);
    const list: string[] = [];
    for (const cell of [...cells].sort((a, b) => rank(a) - rank(b) || a.index - b.index)) {
      const style = surface(cell.back);
      const place: Place = { width: cell.inner, back: cell.back, align: cell.column.align ?? align, narrow: cell.inner < 75 };
      const line = group.divider && cell.index > 0 && !cell.filled && !cells[cell.index - 1].filled;
      const y = cell.filled ? Math.max(padY, 7 * squeeze) : padY;
      list.push(`<div class="co ${style.name}"${style.attr} style="grid-column:${cell.index + 1};grid-row:1;${y || cell.filled ? `padding:${f(y)}mm ${f(cell.padRight)}mm ${f(y)}mm ${f(cell.padLeft)}mm;` : ""}${cell.filled && !panels.has(cell.index) ? `background-color:${cell.back.background};` : ""}${place.align ? `text-align:${place.align};` : ""}${group.align === "center" ? "align-self:center;" : group.align === "bottom" ? "align-self:end;" : ""}${line ? `margin-left:${f(-(group.gap ?? 8) / 2)}mm;padding-left:${f((group.gap ?? 8) / 2)}mm;border-left:.6pt solid var(--r);` : ""}">${await drawColumn(cell.column, place)}</div>`);
    }
    return list.join("\n");
  }
  async function drawGroup(group: Group, place: Place, first: boolean): Promise<string> {
    const { cells, gaps } = measureColumns(group, place.width, place.back, null);
    return `<div class="bl gp${first ? " first" : ""}" style="display:grid;grid-template-columns:${cells.map((cell) => `${f(cell.width)}mm`).join(" ")};column-gap:${f(gaps)}mm">${await cellsHtml(cells, group, place.align, new Set())}</div>`;
  }

  const lastFull = layout.rows.map((row) => row.columns.some(has)).lastIndexOf(true);
  let panel: { x: number; width: number; colour: string; row: number }[] = [];
  const rows: string[] = [];
  for (const [index, row] of layout.rows.entries()) {
    const back: Surface = row.fill ? { background: filled(row.fill, row.text), second: row.fill2 ? fadeFor(filled(row.fill, row.text), filled(row.fill2, row.text), params.ink) : undefined, text: row.text } : { background: paper, text: row.text };
    const { cells, gaps, left, right } = measureColumns(row, page[0], back, { left: margin.left, right: margin.right });
    const panels = new Set<number>();
    // A filled column is a side panel, or the whole sheet when it is the only one: it runs down every page to the edge of the paper.
    if (index === lastFull && !row.fill) {
      let x = left;
      for (const cell of cells) { if (cell.filled && (!row.height || index === layout.rows.length - 1)) { panels.add(cell.index); panel = [...panel, { x, width: cell.width, colour: cell.back.background, row: index }]; } x += cell.width + gaps; }
    }
    const top = index === 0 ? margin.top : row.fill ? 7 * squeeze : 0;
    const after = row.fill ? 7 * squeeze : 0;
    const filledCells = cells.some((cell) => cell.filled) && !row.fill;
    const style = surface(back);
    let paint = "";
    if (row.fill) {
      const slant = row.slant ?? 0;
      if (row.fill2 || slant) {
        // Drawn as pictures, because a clipped or layered box is written last into the PDF and software would then read the header after everything else.
        // The slope is kept below the text. Its picture starts 1 mm higher than it needs to, so no seam shows where the two meet.
        const picture = (path: string) => `url(&quot;data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="0"><stop offset="0" stop-color="${back.background}"/><stop offset="1" stop-color="${back.second ?? back.background}"/></linearGradient></defs><path fill="url(#g)" d="${path}"/></svg>`)}&quot;)`;
        const tall = Math.min(slant, 30) + 1;
        paint = slant ? `background:${picture("M0 0H100V100H0Z")} 0 0/100% calc(100% - ${f(tall - 0.8)}mm) no-repeat,${picture(`M0 0H100V${f(100 / tall)}L0 100Z`)} 0 100%/100% ${f(tall)}mm no-repeat;` : `background:${picture("M0 0H100V100H0Z")} 0 0/100% 100% no-repeat;`;
      } else paint = `background-color:${back.background};`;
    }
    const slope = row.slant ? Math.min(row.slant, 30) : 0;
    const line = row.line ? `border-${row.line === "above" ? "top" : "bottom"}:.75pt ${row.dashed ? "dashed" : "solid"} var(--r);` : "";
    const inset = line && !row.fill ? `margin-left:${f(left)}mm;margin-right:${f(right)}mm;` : "";
    const pad = inset ? [0, 0] : [right, left];
    rows.push(`<div class="row ${style.name}${index === 0 ? " top" : ""}${row.fill || filledCells ? " full" : ""}"${style.attr} style="grid-template-columns:${cells.map((cell) => `${f(cell.width)}mm`).join(" ")};column-gap:${f(gaps)}mm;padding:${f(filledCells ? 0 : top + (row.line === "above" && index ? 2.2 * squeeze : 0))}mm ${f(pad[0])}mm ${f(filledCells ? 0 : after + slope + (row.line === "below" && !row.fill ? 2.2 * squeeze : 0))}mm ${f(pad[1])}mm;${row.height ? `min-height:${f(row.height * squeeze)}mm;` : ""}${paint}${line}${inset}"${panels.size ? " data-panel" : ""}>${await cellsHtml(cells, row, undefined, panels, filledCells ? Math.max(top, 7 * squeeze) : 0)}</div>`);
  }

  const h = layout.headings;
  const footed = Boolean(layout.rows[layout.rows.length - 1]?.foot);
  const css = `
.page{font-family:${fontStack(args.bodyFont)};font-size:${params.size}pt;line-height:${params.lineHeight};color:var(--t)}
${surfaces.map((rule, i) => `.s${i}{${rule};color:var(--t)}`).join("\n")}
h1,h2,h3,b{font-size:inherit;font-weight:inherit} ul{list-style:none} a{color:inherit;text-decoration:none}
.row{display:grid;margin-top:calc(var(--gap)*6mm)} .row.top{margin-top:0} .row.full+.row.full{margin-top:0}
.co{min-width:0}
${footed ? `.page{display:flex;flex-direction:column;min-height:${f(page[1] - margin.bottom - 1)}mm} .page>.row{flex:none} .page>.row:last-child{margin-top:auto}` : ""}
.sign h1::before{content:var(--before,"")} .sign h1::after{content:var(--after,"")} .al{display:inline-block;font-size:max(8.2pt,.8em);font-weight:400;text-transform:none;letter-spacing:0;color:var(--m)}
${h.before ? `.hd span::before{content:${sign(h.before)}}` : ""}${h.after ? `.hd span::after{content:${sign(h.after)}}` : ""}
.bl,.bx{margin-top:calc(var(--gap)*3.4mm)} .bl.sc,.bl.gp,.bx{margin-top:calc(var(--gap)*5.2mm)} .bl.first,.bx.first,.bl.sc.first{margin-top:0}
.nm+.hl{margin-top:calc(var(--gap)*1.4mm)} .hl p{line-height:1.3} .hl.soft{color:var(--m)}
.mono{display:block} img.mono{overflow:clip!important;overflow-clip-margin:content-box} .mid .mono,[style*="text-align:center"]>.mo .mono{margin:0 auto}
[style*="text-align:right"]>.mo .mono{margin-left:auto}
.ct .line{display:flex;flex-wrap:wrap;gap:.15em 1.5em} [style*="text-align:center"]>.ct .line,.ct[style*="text-align:center"] .line{justify-content:center} [style*="text-align:right"]>.ct .line,.ct[style*="text-align:right"] .line{justify-content:flex-end}
.ct li{overflow-wrap:anywhere;line-height:1.4} .ct .whole li{white-space:nowrap} .ct li:has(>.icon){display:flex;align-items:baseline} .ct li>.icon{align-self:flex-start;margin-top:.14em} .ct li>a,.ct li>span[data-role="contact"]{min-width:0} .ct .stack li+li,.ct .labelled li+li{margin-top:calc(var(--gap)*.35em)} .cl{display:inline-block;width:17mm;color:var(--m)}
.icon{display:inline-block;width:1.12em;height:1.12em;vertical-align:-.2em;margin-right:.5em;color:var(--h);flex:none}
.hd{font-family:${h.font === "body" ? fontStack(args.bodyFont) : fontStack(args.headingFont)};font-weight:${h.weight};font-size:max(${Math.max(8.2, params.minSize ?? 0)}pt,${h.size * squeeze}em);line-height:1.25;color:var(--h);margin-bottom:calc(var(--gap)*.5em)${h.caps ? ";text-transform:uppercase;letter-spacing:.06em" : ""}${h.italic ? ";font-style:italic" : ""}}
.hd.mid{text-align:center;justify-content:center} .hd.end{text-align:right;justify-content:flex-end}
.hd.rule-below{border-bottom:.8pt solid var(--a);padding-bottom:.18em} .hd.rule-above{border-top:.8pt solid var(--a);padding-top:.35em}
.hd.rule-beside{display:flex;align-items:center;gap:.7em} .hd.rule-beside::after{content:"";flex:1;height:.7pt;background-color:var(--a)} .hd.rule-beside.mid::before{content:"";flex:1;height:.7pt;background-color:var(--a)}
.hd.rule-beside .icon{margin-right:0}
.hd.bar{border-left:3pt solid var(--a);padding-left:.55em}
.hd.filled{background-color:var(--a);color:var(--oa);padding:.22em .6em} .hd.filled .icon{color:inherit} .hd.tab .icon{color:var(--a)}
.hd.tab{color:var(--oa)} .hd.tab span{display:inline-block;line-height:1.2;background-color:var(--a);padding:.18em .7em;border-radius:1mm}
.hd.dot::before{content:"";display:inline-block;width:.55em;height:.55em;border-radius:50%;background-color:var(--a);margin-right:.55em;vertical-align:.06em}
.rail{display:grid;grid-template-columns:${f(h.rail)}mm minmax(0,1fr);column-gap:5mm} .rail .hd{margin-bottom:0;align-self:start;break-after:auto}
.en:not(:has(li:nth-child(4))){break-inside:avoid} .en+.en{margin-top:calc(var(--gap)*1.05em)} .ti{font-weight:700;line-height:1.3} .og{line-height:1.35} .me{color:var(--m);font-size:.95em;line-height:1.4}
.en.right{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:5mm} .en.right .me{text-align:right} .en.right .bu{grid-column:1/-1}
.en.left{display:grid;column-gap:4mm} .en.left .me{grid-column:1;grid-row:1/span 2} .en.left .wh,.en.left .bu{grid-column:2} .en.left .wh{grid-row:1}
.en.margin{display:grid;column-gap:5mm} .en.margin .me{grid-column:2;grid-row:1/span 2;text-align:right} .en.margin .wh,.en.margin .bu{grid-column:1} .en.margin .wh{grid-row:1}
.en.under .me{display:flex;flex-wrap:wrap;gap:0 .9em} .en.under.mid .me{justify-content:center}
.bu{margin-top:calc(var(--gap)*.3em)${layout.bullet === "none" ? "" : `;list-style:${layout.bullet === "dash" ? '"–  "' : layout.bullet} outside;padding-left:1.15em`}} .bu li+li{margin-top:calc(var(--gap)*.22em)} .bu li::marker{color:var(--a)} .mid .bu li{list-style:none} .mid .bu{padding-left:0}
.es.timeline .en{margin-top:0;margin-left:1.4mm;border-left:1pt solid var(--r);padding:0 0 calc(var(--gap)*4mm) 5.5mm} .es.timeline .en:last-child{padding-bottom:0} .es.timeline .wh .ti::before{content:"";float:left;width:2.8mm;height:2.8mm;border-radius:50%;background-color:var(--a);margin:.14em 0 0 calc(-5.5mm - 1.9mm)} .es.timeline .en.left .wh .ti::before{margin-left:calc(-5.5mm - 1.9mm - 4mm - var(--gutter))}
.es.cards .en{background-color:var(--c);padding:3.2mm 4mm;border-radius:1.6mm;break-inside:avoid} .es.cards .en,.es.cards .me{color:var(--ct)} .es.cards .en+.en{margin-top:calc(var(--gap)*2.6mm)}
.pr,.pa,.bu li{max-width:44em} [style*="text-align:center"] :is(.pr,.pa,.bu li),[style*="text-align:right"] :is(.pr,.pa,.bu li){max-width:none}
.es.ruled .en+.en{border-top:.6pt solid var(--r);padding-top:calc(var(--gap)*.8em);margin-top:calc(var(--gap)*.8em)}
.es[style*="columns"] .en{break-inside:avoid} .es.ruled[style*="columns"] .en+.en{border-top:0;padding-top:0}
.gr+.gr{margin-top:calc(var(--gap)*.4em)} .gs[style] .gr+.gr{margin-top:0} .gl{font-weight:700} b.gl{margin-right:.3em}
.list li+li{margin-top:calc(var(--gap)*.16em)} .list.grid li{margin-top:0}
.chips{display:flex;flex-wrap:wrap;gap:1.5mm 1.8mm;margin-top:.2em} .chips li{background-color:var(--c);color:var(--ct);border-radius:3.4mm;padding:.14em .8em;line-height:1.35} .chips.grid li{text-align:center} [style*="text-align:center"] .chips{justify-content:center}
.lead{font-size:1.18em;line-height:1.42}
.ss{display:grid;gap:4mm 6mm} .sv{font-weight:700;line-height:1.1;color:var(--h)} .sl{color:var(--m);font-size:.95em;line-height:1.3;margin-top:.15em}
.ss.ruled .st{border-top:1.2pt solid var(--a);padding-top:1.6mm} .ss.cards .st{background-color:var(--c);padding:3mm 4mm;border-radius:1.6mm} .ss.cards .sv,.ss.cards .sl{color:var(--ct)}
.le,.lb,.sg{font-size:1.04em} .le p{line-height:1.45} .le.wide,.lb{margin-top:calc(var(--gap)*4.6mm)} .le.wide.first,.lb.first{margin-top:0} .pa+.pa{margin-top:calc(var(--gap)*.8em)} .sg{margin-top:calc(var(--gap)*3mm)}
.drop .pa:first-child::first-letter{initial-letter:3} .drop.two .pa:first-child::first-letter{initial-letter:2} .drop .pa:first-child::first-letter{color:var(--h);font-family:${fontStack(args.headingFont)};font-weight:700;margin-right:.14em}
.ru{margin-top:calc(var(--gap)*3.6mm);height:0} .ru+.bl,.ru+.bx,.ru+.bl.sc{margin-top:calc(var(--gap)*3.6mm)} .ru.first{margin-top:0}
.pa,.bu li,.pr,.gr,.st,.ct,.nm,.hl{break-inside:avoid} .wh,.me{break-inside:avoid;break-after:avoid} .hd{break-after:avoid;break-inside:avoid}
`;

  const running = layout.footer.show === "none" ? null : { name: layout.footer.show === "name-page" ? parts.name : "", page: true };
  const pageCss = (panelTop: number): string => {
    const wash = paper === "#ffffff" ? "" : `<rect x="-1" y="-1" width="${page[0] + 2}" height="${page[1] + 2}" fill="${paper}"/>`;
    const panels = (first: boolean) => panel.map((item) => { const y = first && item.row > 0 ? panelTop : -1; const [x, end] = [item.x <= 0.1 ? -1 : item.x, item.x + item.width >= page[0] - 0.1 ? page[0] + 1 : item.x + item.width]; return `<rect x="${f(x)}" y="${f(y)}" width="${f(end - x)}" height="${f(page[1] + 1 - y)}" fill="${item.colour}"/>`; }).join("");
    // A strip drawn exactly as wide as the text would touch it, so it is drawn a little wider.
    const widen = (shape: Shape): Shape => (shape.kind === "rect" && shape.h > 150 && !shape.from.endsWith("right") && Math.abs(shape.x - margin.left) < 6 && Math.abs(shape.x + shape.w - (page[0] - margin.right)) < 6 && margin.left > 12 ? { ...shape, x: margin.left - 7, w: page[0] - margin.right - margin.left + 14 } : shape);
    const shapes = (first: boolean) => layout.shapes.map(widen).filter((shape) => shape.on === "all" || (shape.on === "first") === first).map((shape) => drawShape(shape, page, colour)).join("");
    const foot = () => {
      if (!running) return "";
      const side = layout.footer.align;
      const at = side === "left" ? margin.left : side === "right" ? page[0] - margin.right - 4 : page[0] / 2;
      const under = panel.find((item) => at >= item.x && at <= item.x + item.width);
      const words = [running.name ? `"${running.name.replace(/["\\]/g, "").replace(/[<>&\r\n]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)}  ·  Page "` : '"Page "', "counter(page)"].join(" ");
      return `@bottom-${side}{content:${words};font:8.5pt ${fontStack(args.bodyFont)};color:${legible(params.muted, under?.colour ?? paper)};padding:0 ${f(margin.right)}mm 0 ${f(margin.left)}mm;vertical-align:middle}`;
    };
    return `@page{size:${page[0]}mm ${page[1]}mm;margin:${f(margin.top)}mm 0 ${f(margin.bottom)}mm;${pageLayer(wash + panels(false) + shapes(false), page, { top: margin.top, left: 0 })};${foot()}}\n@page:first{margin-top:0;${pageLayer(wash + panels(true) + shapes(true), page, { top: 0, left: 0 })}}`;
  };
  // A smallest size asked for holds for dates, contact details and labels too.
  const least = (code: string) => (params.minSize ? code.replace(/font-size:([\d.]+(?:em|pt))/g, `font-size:max($1,${params.minSize}pt)`) : code);
  return { body: least(`<main class="page">${rows.join("\n")}</main>`), css: least(css), expected, fonts: [...fonts], running, pageCss, needsPanelTop: panel.some((item) => item.row > 0) };
}
