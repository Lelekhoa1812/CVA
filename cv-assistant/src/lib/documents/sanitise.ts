import * as cheerio from "cheerio";
import * as csstree from "css-tree";
import { findFont, fontStack } from "./font-catalog";
import { SECTION_IDS } from "./types";

// Motivation vs Logic:
// Motivation: the stylesheet and page layout can be written by a model that has read untrusted text. Chromium would follow a url(), run a
// script or print a sentence hidden in `content`.
// Logic: allowlists only. Anything not named here is removed and reported. Constructs that only make sense as an attack or a data leak mark
// the whole input as hostile, and the caller throws it away. The renderer repeats the protection: no scripts, no network.

export type Dropped = { what: string; why: string };
export type CssResult = { css: string; dropped: Dropped[]; hostile: boolean };
export type HtmlResult = { html: string; dropped: Dropped[]; hostile: boolean };

export const MAX_CSS = 40_000;
export const MAX_HTML = 60_000;
const MAX_RULES = 300;

// No `position`: Chromium paints positioned text last, so software reading the PDF gets it out of order.
const PROPERTIES = new Set([
  "color", "background-color", "background", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "text-align", "text-transform",
  "text-decoration", "text-decoration-line", "text-decoration-color", "text-decoration-thickness", "text-decoration-style", "text-underline-offset", "vertical-align", "white-space", "font-variant-numeric",
  "margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "margin-block", "margin-inline", "padding", "padding-top", "padding-right", "padding-bottom", "padding-left", "padding-block", "padding-inline",
  "border", "border-top", "border-right", "border-bottom", "border-left", "border-width", "border-style", "border-color", "border-radius",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
  "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
  "display", "width", "min-width", "max-width", "height", "min-height", "box-sizing", "gap", "row-gap", "column-gap", "grid-template-columns", "grid-column",
  "flex", "flex-grow", "flex-shrink", "flex-basis", "flex-wrap", "flex-direction", "align-items", "align-self", "align-content", "justify-content", "justify-items", "justify-self",
  "list-style", "list-style-type", "list-style-position", "content",
]);
const FUNCTIONS = new Set(["rgb", "rgba", "hsl", "hsla", "calc", "min", "max", "clamp", "var", "repeat", "minmax", "fit-content"]);
const VARIABLES = new Set(["--accent", "--accent-text", "--on-accent", "--ink", "--muted", "--tint", "--font-body", "--font-heading", "--size", "--lh", "--gap", "--mx", "--my"]);
const DISPLAY = new Set(["block", "inline", "inline-block", "flex", "inline-flex", "grid", "inline-grid", "list-item", "contents", "flow-root"]);
const PSEUDO = new Set(["first-child", "last-child", "nth-child", "nth-of-type", "first-of-type", "last-of-type", "only-child", "not", "is", "where", "empty", "before", "after", "marker"]);
const HOSTILE_FUNCTIONS = /^(url|src|image|image-set|-webkit-image-set|cross-fade|element|expression|attr|paint|env|local|format)$/i;
export const MAX_TRACKING_EM = 0.08;

const text = (node: csstree.CssNode) => csstree.generate(node);

export function sanitiseCss(input: string): CssResult {
  const dropped: Dropped[] = [];
  let hostile = false;
  const drop = (what: string, why: string, bad = false) => {
    if (dropped.length < 40) dropped.push({ what: what.replace(/\s+/g, " ").slice(0, 80), why });
    if (bad) hostile = true;
  };
  const source = String(input ?? "");
  if (!source.trim()) return { css: "", dropped, hostile };
  if (source.length > MAX_CSS) return { css: "", dropped: [{ what: "stylesheet", why: "It is too long." }], hostile: false };
  if (/<\s*[/!a-z]/i.test(source)) return { css: "", dropped: [{ what: "stylesheet", why: "It contains HTML." }], hostile: true };
  // Escapes can spell url( without the letters. Real stylesheets need them only inside a content string, and there we use the character itself.
  const unescaped = source.replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => { const code = Number.parseInt(hex, 16); return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ""; });
  if (/\\/.test(unescaped)) return { css: "", dropped: [{ what: "stylesheet", why: "It contains escaped characters." }], hostile: true };
  if (/url\s*\(|expression\s*\(|javascript:|@import|image-set|-moz-binding|behavior\s*:/i.test(unescaped.replace(/\/\*[\s\S]*?\*\//g, ""))) drop("external reference", "Links to other files are not allowed.", true);

  let tree: csstree.StyleSheet;
  try {
    tree = csstree.parse(unescaped, { onParseError: (error) => drop(error.message, "It could not be read.") }) as csstree.StyleSheet;
  } catch {
    return { css: "", dropped: [...dropped, { what: "stylesheet", why: "It could not be read." }], hostile };
  }

  const output: string[] = [];
  const visit = (list: csstree.List<csstree.CssNode>) => {
    list.forEach((node) => {
      if (node.type === "Comment" || node.type === "WhiteSpace") return;
      if (node.type === "Atrule") {
        if (node.name.toLowerCase() === "media" && node.block && /^(print|all|screen,\s*print|print,\s*screen)$/i.test(node.prelude ? text(node.prelude) : "")) return visit(node.block.children);
        return drop(`@${node.name}`, "Only plain rules are allowed.", /^(import|font-face|namespace|charset|document)$/i.test(node.name));
      }
      if (node.type !== "Rule") return drop(text(node), "It is not a style rule.");
      if (output.length >= MAX_RULES) return drop("extra rules", "There are too many rules.");
      const selector = selectorFor(node.prelude, drop);
      if (!selector) return;
      const pseudo = selector.split(",").every((part) => /::(before|after)$/.test(part));
      const lines: string[] = [];
      node.block.children.forEach((item) => {
        if (item.type !== "Declaration") return drop(text(item), "It could not be read.");
        const clean = declaration(item, pseudo, drop);
        if (clean) lines.push(clean);
      });
      if (lines.length) output.push(`${selector}{${lines.join(";")}}`);
    });
  };
  visit(tree.children);
  const css = output.join("\n");
  if (/[<\\@]|url\(/i.test(css)) return { css: "", dropped: [...dropped, { what: "stylesheet", why: "It is not safe to use." }], hostile: true };
  return { css: hostile ? "" : css, dropped, hostile };
}

function selectorFor(prelude: csstree.Raw | csstree.SelectorList, drop: (what: string, why: string, bad?: boolean) => void): string | null {
  if (prelude.type !== "SelectorList") { drop(text(prelude), "The selector could not be read."); return null; }
  const kept: string[] = [];
  prelude.children.forEach((selector) => {
    let ok = true;
    csstree.walk(selector, (node) => {
      if (node.type === "TypeSelector") {
        const name = node.name.toLowerCase();
        if (name === "body" || name === "html") { (node as unknown as { type: string; name: string }).type = "ClassSelector"; node.name = "page"; } else if (name === "*" || !TAGS.has(name)) ok = false;
      } else if (node.type === "PseudoClassSelector") {
        if (node.name === "root") { (node as unknown as { type: string }).type = "ClassSelector"; node.name = "page"; } else if (!PSEUDO.has(node.name)) ok = false;
      } else if (node.type === "PseudoElementSelector") {
        if (!PSEUDO.has(node.name)) ok = false;
      } else if (node.type === "AttributeSelector") {
        if (!/^\[data-(section|slot)="?[a-z]+"?\]$/.test(text(node))) ok = false;
      } else if (node.type === "Raw" || node.type === "NestingSelector" || node.type === "IdSelector") ok = false;
    });
    const value = text(selector);
    if (!ok || value.length > 160) drop(value, "This selector is not allowed."); else kept.push(value);
  });
  return kept.length ? kept.join(",") : null;
}

function declaration(node: csstree.Declaration, pseudo: boolean, drop: (what: string, why: string, bad?: boolean) => void): string | null {
  const name = node.property.toLowerCase();
  const raw = text(node.value).trim();
  const label = `${name}: ${raw}`;
  if (!PROPERTIES.has(name)) { drop(label, "This property is not allowed."); return null; }
  if (node.value.type !== "Value") { drop(label, "The value could not be read."); return null; }
  let bad: { why: string; hostile?: boolean } | null = null;
  let negative = false;
  let usesVariable = false;
  csstree.walk(node.value, (part) => {
    if (part.type === "Url") bad = { why: "Links to other files are not allowed.", hostile: true };
    else if (part.type === "Function") {
      const fn = part.name.toLowerCase();
      if (HOSTILE_FUNCTIONS.test(fn)) bad = { why: "This function is not allowed.", hostile: true };
      else if (!FUNCTIONS.has(fn)) bad ??= { why: "This function is not allowed." };
      if (fn === "var") {
        usesVariable = true;
        const first = part.children.first;
        if (!first || first.type !== "Identifier" || !VARIABLES.has(first.name)) bad ??= { why: "This variable does not exist." };
      }
    } else if (part.type === "Raw" && name !== "font-family" && !usesVariable) bad ??= { why: "The value could not be read." };
    else if (part.type === "String" && name !== "content" && name !== "font-family") bad ??= { why: "Text is not allowed here." };
    else if ((part.type === "Dimension" || part.type === "Number" || part.type === "Percentage") && part.value.startsWith("-")) negative = true;
  });
  if (bad) { const found = bad as { why: string; hostile?: boolean }; drop(label, found.why, found.hostile); return null; }

  if (name === "font-family") {
    if (/var\(--font-(body|heading)\)/.test(raw)) return `font-family:${raw.match(/var\(--font-(?:body|heading)\)/)![0]}`;
    const font = raw.split(",").map((item) => findFont(item)).find(Boolean);
    if (!font) { drop(label, "This font is not available."); return null; }
    return `font-family:${fontStack(font.id)}`;
  }
  if (name === "content") {
    if (/^(none|normal|"")$/.test(raw)) return `content:${raw}`;
    const match = raw.match(/^"([^"\\]{1,3})"$/u);
    // Words in `content` would print as claims that nobody checked.
    if (!match || /[\p{L}\p{N}]/u.test(match[1])) { drop(label, "Text cannot be added from a stylesheet.", /[\p{L}\p{N}]{2}/u.test(raw)); return null; }
    return `content:${raw}`;
  }
  if (name === "letter-spacing") {
    if (/^(normal|0)$/.test(raw)) return `letter-spacing:${raw}`;
    const em = raw.match(/^(-?[\d.]+)em$/);
    if (!em) { drop(label, "Letter spacing must be in em."); return null; }
    const value = Math.max(-0.04, Math.min(MAX_TRACKING_EM, Number(em[1])));
    if (value !== Number(em[1])) drop(label, `Letter spacing was limited to ${value}em so the text can still be read by software.`);
    return `letter-spacing:${value}em`;
  }
  if (name === "display" && !DISPLAY.has(raw)) { drop(label, "This display value is not allowed."); return null; }
  if (name === "height" && !pseudo) { drop(label, "Only decorations can use this."); return null; }
  if (/^flex-direction$/.test(name) && /reverse/.test(raw)) { drop(label, "Reversed order confuses readers."); return null; }
  if (name === "flex-wrap" && /reverse/.test(raw)) { drop(label, "Reversed order confuses readers."); return null; }
  if (name === "white-space" && !/^(normal|nowrap)$/.test(raw)) { drop(label, "This value is not allowed."); return null; }
  if (name === "text-transform" && !/^(none|uppercase|lowercase|capitalize)$/.test(raw)) { drop(label, "This value is not allowed."); return null; }
  if (name === "color" && /transparent|currentcolor/i.test(raw)) { drop(label, "Text must be visible."); return null; }
  if (name === "line-height" && /^[\d.]+$/.test(raw) && Number(raw) < 1) { drop(label, "Lines would overlap."); return null; }
  if (negative && !pseudo && name !== "word-spacing") { drop(label, "Negative values make text overlap."); return null; }
  if (/^list-style(-type)?$/.test(name) && !/^(none|disc|circle|square|inside|outside|\s)+$/.test(raw)) { drop(label, "This marker is not allowed."); return null; }
  // Text in the accent colour uses the version that is dark enough to read.
  if (name === "color" && raw === "var(--accent)") return "color:var(--accent-text)";
  if (!usesVariable) {
    const match = csstree.lexer.matchProperty(name, node.value);
    if (match.error) { drop(label, "This value is not valid."); return null; }
  }
  return `${name}:${raw}`;
}

export const TAGS = new Set(["main", "section", "header", "footer", "article", "aside", "div", "h1", "h2", "h3", "p", "ul", "ol", "li", "span", "strong", "em", "a", "br", "hr", "time"]);
export const EACH = ["contact", "items", "bullets", "groups", "recipient", "paragraphs"] as const;
export const BINDS = ["name", "headline", "text", "label", "title", "subtitle", "org", "location", "dates", "date", "greeting", "closing", "signature"] as const;
const HTML_ATTRIBUTES: Record<string, (value: string) => boolean> = {
  class: (value) => /^[\w -]{1,120}$/.test(value),
  "data-each": (value) => (EACH as readonly string[]).includes(value),
  "data-bind": (value) => (BINDS as readonly string[]).includes(value),
  "data-if": (value) => ([...BINDS, ...EACH] as readonly string[]).includes(value),
  "data-href": (value) => value === "" || value === "href" || value === "text",
  "data-section": (value) => value === "letter" || (SECTION_IDS as readonly string[]).includes(value),
  "data-slot": (value) => value === "main" || value === "side",
};
const MAX_ELEMENTS = 400;
const MAX_DEPTH = 20;

/** Cleans a page layout. Layouts hold placeholders only, so any letters or digits in them are removed too. */
export function sanitiseHtml(input: string): HtmlResult {
  const dropped: Dropped[] = [];
  let hostile = false;
  const drop = (what: string, why: string, bad = false) => {
    if (dropped.length < 40) dropped.push({ what: what.replace(/\s+/g, " ").slice(0, 80), why });
    if (bad) hostile = true;
  };
  const source = String(input ?? "");
  if (!source.trim()) return { html: "", dropped, hostile };
  if (source.length > MAX_HTML) return { html: "", dropped: [{ what: "layout", why: "It is too long." }], hostile: false };
  const $ = cheerio.load(source.replace(/^\s*<!doctype[^>]*>/i, ""), null, false);
  let count = 0;
  const walk = (nodes: ReturnType<typeof $.root>[0]["children"], depth: number) => {
    for (const node of [...nodes]) {
      if (node.type === "text") {
        if (/[\p{L}\p{N}]/u.test(node.data)) { drop(node.data.trim(), "Text must come from your profile, not from the layout."); node.data = ""; }
        continue;
      }
      if (node.type !== "tag") {
        if (node.type !== "comment") drop(node.type, "This is not allowed.", node.type === "script" || node.type === "style");
        $(node).remove();
        continue;
      }
      const tag = node.name.toLowerCase();
      count += 1;
      if (!TAGS.has(tag) || depth > MAX_DEPTH || count > MAX_ELEMENTS) {
        drop(`<${tag}>`, "This element is not allowed.", /^(script|style|iframe|object|embed|svg|math|link|meta|base|form|input|button|img|video|audio|template|frame|frameset|applet)$/.test(tag));
        $(node).remove();
        continue;
      }
      for (const [name, value] of Object.entries(node.attribs)) {
        const allowed = HTML_ATTRIBUTES[name.toLowerCase()];
        if (allowed?.(value)) continue;
        drop(`${name}="${value}"`, "This attribute is not allowed.", /^on/i.test(name) || /^(src|srcset|srcdoc|action|formaction|xlink:href)$/i.test(name));
        delete node.attribs[name];
      }
      walk(node.children, depth + 1);
    }
  };
  walk($.root()[0].children, 1);
  return { html: hostile ? "" : $.html(), dropped, hostile };
}
