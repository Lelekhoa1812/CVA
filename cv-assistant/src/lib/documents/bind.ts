import { languagesOf } from "./facts";
import * as cheerio from "cheerio";
import type { Element } from "domhandler";
import { BASE_CSS, LABELS, LETTER_LAYOUT, LOCKED_CSS, RESUME_LAYOUT, columnsCss, getSeed, kindCss, sectionBlock } from "./templates";
import { compose } from "./compose";
import { completeLayout, findBlock, neededBlocks, places } from "./layout";
import { onColour, readable, tintOf } from "./colour";
import { FONT_IDS, FONTS, findFont, fontStack, type FontId } from "./font-catalog";
import { fontFaces, fontFor } from "./fonts";
import { SECTION_IDS, type ContactField, type ContentDoc, type Design, type DesignParams, type FactSnapshot, type SectionId } from "./types";

type Item = { title: string; org: string; location: string; dates: string; bullets: Array<{ text: string }> };
type Scope = Record<string, unknown>;
type SectionView = { id: SectionId; scope: Scope; texts: string[] };

export type Expected = { text: string; role: "name" | "contact" | "heading" | "title" | "fact" | "wording" };
export type BoundPage = {
  /** The page. A side panel that starts below other rows needs its top in millimetres, measured from the same page printed without it. */
  html(panelTop?: number): string;
  needsPanelTop: boolean; expected: Expected[]; text: string; fonts: FontId[]; running: { name: string } | null;
};
/** What there is to print, ready for a layout. */
export type PageParts = {
  name: string; headline: string; contacts: Array<{ field: ContactField; text: string; href: string }>;
  sections: Partial<Record<SectionId, { label: string; text?: string; items?: Array<{ title: string; org: string; location: string; dates: string; bullets: string[] }>; groups?: Array<{ label: string; items: string[] }> }>>;
  letter: { date: string; recipient: string[]; greeting: string; paragraphs: string[]; closing: string } | null;
  /** The person's own photo as a data address, when the page has a place for it. */
  photo?: string;
};
export class LayoutError extends Error {}

const webLabel = (url: string) => url.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "");
const webHref = (url: string) => (/^https?:\/\//i.test(url) ? url : /^[\w-]+(\.[\w-]+)+/.test(url) ? `https://${url}` : "");

export function contacts(facts: FactSnapshot, hidden: ContactField[]) {
  const all: Array<{ field: ContactField; text: string; href: string }> = [
    { field: "email", text: facts.email, href: facts.email ? `mailto:${facts.email}` : "" },
    { field: "phone", text: facts.phone, href: facts.phone ? `tel:${facts.phone.replace(/[^\d+]/g, "")}` : "" },
    { field: "linkedin", text: webLabel(facts.linkedin), href: webHref(facts.linkedin) },
    { field: "website", text: webLabel(facts.website), href: webHref(facts.website) },
  ];
  return all.filter((item) => item.text && !hidden.includes(item.field));
}

function sectionViews(content: ContentDoc, facts: FactSnapshot, design: Design): SectionView[] {
  const label = (id: SectionId) => design.labels[id] || LABELS[id];
  const entries = (list: Item[]) => list.flatMap((item) => [item.title, item.org, item.location, item.dates, ...item.bullets.map((bullet) => bullet.text)]).filter(Boolean);
  const views: Partial<Record<SectionId, { scope: Scope; texts: string[] }>> = {};
  if (content.summary?.text) views.summary = { scope: { text: content.summary.text }, texts: [content.summary.text] };
  const experience = content.experience.flatMap((entry): Item[] => {
    const fact = facts.experience.find((item) => item.id === entry.factId);
    return fact ? [{ title: fact.role || fact.company, org: fact.role ? fact.company : "", location: fact.location, dates: fact.dates, bullets: entry.bullets.map(({ text }) => ({ text })) }] : [];
  });
  if (experience.length) views.experience = { scope: { items: experience }, texts: entries(experience) };
  const projects = content.projects.flatMap((entry): Item[] => {
    const fact = facts.projects.find((item) => item.id === entry.factId);
    return fact ? [{ title: fact.name, org: "", location: "", dates: "", bullets: entry.bullets.map(({ text }) => ({ text })) }] : [];
  });
  if (projects.length) views.projects = { scope: { items: projects }, texts: entries(projects) };
  const education = content.education.flatMap((id): Item[] => {
    const fact = facts.education.find((item) => item.id === id);
    return fact ? [{ title: fact.qualification || fact.school, org: fact.qualification ? fact.school : "", location: "", dates: fact.dates, bullets: [] }] : [];
  });
  if (education.length) views.education = { scope: { items: education }, texts: entries(education) };
  const groups = content.skills.filter((group) => group.items.length).map((group) => ({ label: group.label, text: group.items.join(", ") }));
  if (groups.length) views.skills = { scope: { groups }, texts: groups.flatMap((group) => [group.label, group.text]).filter(Boolean) };
  if (content.showLanguages && facts.languages) { const languages = languagesOf(content, facts); views.languages = { scope: { text: languages }, texts: [languages] }; }
  const order = [...design.order, ...SECTION_IDS.filter((id) => !design.order.includes(id))];
  return order.flatMap((id) => { const view = views[id]; return view ? [{ id, scope: { ...view.scope, label: label(id) }, texts: [label(id), ...view.texts] }] : []; });
}

/** The job title under the name. A person's latest job may have nothing to do with where they are heading, so it is not claimed as a title then. */
export const headlineOf = (content: ContentDoc, facts: FactSnapshot): string => (content.showHeadline ? content.headline ?? facts.experience[0]?.role ?? "" : "");

export function pageParts(design: Design, content: ContentDoc, facts: FactSnapshot): PageParts {
  const sections: PageParts["sections"] = {};
  if (content.kind === "resume") {
    for (const { id, scope } of sectionViews(content, facts, design)) {
      sections[id] = {
        label: scope.label as string, text: scope.text as string | undefined, items: (scope.items as Item[] | undefined)?.map((item) => ({ ...item, bullets: item.bullets.map((bullet) => bullet.text) })),
        groups: id === "skills" ? content.skills.filter((group) => group.items.length) : undefined,
      };
    }
  }
  const letter = content.letter ? { ...content.letter, paragraphs: content.letter.paragraphs.map((item) => item.text) } : null;
  return { name: facts.name, headline: headlineOf(content, facts), contacts: contacts(facts, content.hiddenContacts), sections, letter: content.kind === "letter" ? letter : null };
}

/** Puts values into placeholders as text nodes. Values are never parsed as HTML. */
function bindElement($: cheerio.CheerioAPI, node: Element, scope: Scope, bound: Expected[]) {
  const each = node.attribs["data-each"];
  if (each !== undefined) {
    const list = scope[each];
    delete node.attribs["data-each"];
    if (Array.isArray(list)) {
      for (const item of list as Scope[]) {
        const copy = $(node).clone()[0] as Element;
        $(node).before(copy);
        // Whitespace between repeated items keeps words apart when the text is copied out.
        $(node).before("\n");
        bindElement($, copy, { ...item }, bound);
      }
    }
    $(node).remove();
    return;
  }
  const condition = node.attribs["data-if"];
  if (condition !== undefined) {
    const value = scope[condition];
    delete node.attribs["data-if"];
    if (!value || (Array.isArray(value) && !value.length)) { $(node).remove(); return; }
  }
  const field = node.attribs["data-bind"];
  if ("data-href" in node.attribs) {
    const href = typeof scope.href === "string" ? scope.href : "";
    delete node.attribs["data-href"];
    if (node.name === "a" && /^(https?:|mailto:|tel:)/i.test(href)) node.attribs.href = href;
  }
  if (field !== undefined) {
    delete node.attribs["data-bind"];
    const value = typeof scope[field] === "string" ? (scope[field] as string) : "";
    if (!value) { $(node).remove(); return; }
    $(node).text(value);
    const role: Expected["role"] = field === "name" ? "name" : field === "label" && /^h[1-3]$/.test(node.name) ? "heading" : field === "title" ? "title" : scope.contact === true ? "contact" : field === "text" ? "wording" : "fact";
    node.attribs["data-role"] = role;
    bound.push({ text: value, role });
    return;
  }
  for (const child of [...node.children]) if (child.type === "tag") bindElement($, child, scope, bound);
}

export function bindLayout(design: Design, content: ContentDoc, facts: FactSnapshot): { body: string; expected: Expected[] } {
  const seed = getSeed(design.seed);
  const $ = cheerio.load(design.html || (content.kind === "letter" ? LETTER_LAYOUT : RESUME_LAYOUT), null, false);
  const root = $("main").first();
  if (!root.length) throw new LayoutError("The layout has no main element.");
  root.addClass("page");
  const contactList = contacts(facts, content.hiddenContacts).map((item) => ({ ...item, contact: true }));
  const headline = headlineOf(content, facts);
  const page: Scope = { name: facts.name, headline, contact: contactList };
  const required = [facts.name, headline, ...contactList.map((item) => item.text)].filter(Boolean);

  if (content.kind === "resume") {
    const main = $('[data-slot="main"]').first();
    if (!main.length) throw new LayoutError("The layout has no main slot.");
    let side = $('[data-slot="side"]').first();
    const custom = new Map<string, string>();
    $("[data-section]").each((_, element) => { custom.set($(element).attr("data-section")!, $.html(element)); $(element).remove(); });
    const views = sectionViews(content, facts, design);
    const inSide = (id: SectionId) => design.columns === 2 && design.sidebar.includes(id);
    if (!views.some((view) => inSide(view.id))) { side.remove(); side = $("nothing"); }
    for (const view of views) {
      const target = inSide(view.id) && side.length ? side : main;
      const element = $(custom.get(view.id) ?? sectionBlock(view.id, seed.entry)).first();
      target.append(element).append("\n");
      required.push(...view.texts);
    }
    const expected: Expected[] = [];
    // Bind in document order so the expected text is in reading order.
    const scopes = new Map(views.map((view) => [view.id as string, view.scope]));
    bindTree($, root[0] as Element, page, scopes, expected);
    assertComplete(required, expected);
    return { body: $.html(root), expected };
  }

  const letter = content.letter;
  if (!letter) throw new LayoutError("The letter has no text.");
  if (!$('[data-section="letter"]').length) throw new LayoutError("The layout has no letter section.");
  const scope: Scope = {
    date: letter.date, greeting: letter.greeting, closing: letter.closing, signature: facts.name, recipient: letter.recipient.map((text) => ({ text })), paragraphs: letter.paragraphs.map(({ text }) => ({ text })),
  };
  const expected: Expected[] = [];
  bindTree($, root[0] as Element, page, new Map([["letter", scope]]), expected);
  assertComplete([...required, letter.date, ...letter.recipient, letter.greeting, ...letter.paragraphs.map((item) => item.text), letter.closing, facts.name].filter(Boolean), expected);
  return { body: $.html(root), expected };
}

function bindTree($: cheerio.CheerioAPI, node: Element, scope: Scope, sections: Map<string, Scope>, bound: Expected[]) {
  const section = node.attribs["data-section"];
  if (section && sections.has(section)) scope = sections.get(section)!;
  if (node.attribs["data-each"] !== undefined || node.attribs["data-bind"] !== undefined || node.attribs["data-if"] !== undefined) return bindElement($, node, scope, bound);
  for (const child of [...node.children]) if (child.type === "tag") bindTree($, child, scope, sections, bound);
}

/** A layout that forgets a placeholder would silently drop a job. */
function assertComplete(required: string[], bound: Expected[]) {
  const count = (list: string[]) => list.reduce((map, text) => map.set(text, (map.get(text) ?? 0) + 1), new Map<string, number>());
  const have = count(bound.map((item) => item.text));
  for (const [text, times] of count(required)) if ((have.get(text) ?? 0) < times) throw new LayoutError(`The layout leaves out "${text.slice(0, 60)}".`);
  for (const [text, times] of have) if (times > required.filter((item) => item === text).length) throw new LayoutError(`The layout repeats "${text.slice(0, 60)}".`);
}

function assertAll(required: string[], bound: Expected[]) {
  const have = bound.map((item) => item.text);
  for (const text of new Set(required)) if (have.filter((item) => item === text).length < required.filter((item) => item === text).length) throw new LayoutError(`The layout leaves out "${text.slice(0, 60)}".`);
}

/** Tightens (positive) or opens up (negative) a design without changing its character. Never below the minimum sizes. */
export function fitParams(params: DesignParams, level: number): DesignParams {
  if (!level) return params;
  const mix = (from: number, to: number, amount: number) => Math.round((from + (to - from) * amount) * 1000) / 1000;
  if (level > 0) {
    const t = Math.min(1, level / 5);
    return {
      ...params, size: Math.max(params.minSize ?? 0, mix(params.size, Math.min(params.size, params.bodyFont === "eb-garamond" ? 10.4 : 9.5), t)), lineHeight: mix(params.lineHeight, Math.min(params.lineHeight, 1.24), t), gap: mix(params.gap, Math.min(params.gap, 0.55), t),
      marginX: mix(params.marginX, Math.min(params.marginX, 14), t), marginY: mix(params.marginY, Math.min(params.marginY, 11), t),
    };
  }
  const t = Math.min(1, -level / 3);
  // The loosest a page may be, only for someone who asked for more pages.
  if (level < -3) return { ...params, size: Math.max(params.size, 12), lineHeight: 1.6, gap: 2.1 };
  return { ...params, size: mix(params.size, Math.max(params.size, Math.min(params.size + 0.9, 12)), t), lineHeight: mix(params.lineHeight, Math.max(params.lineHeight, 1.56), t), gap: mix(params.gap, Math.max(params.gap, 1.6), t) };
}

const fontId = (value: string, fallback: FontId): FontId => (FONT_IDS.includes(value as FontId) ? (value as FontId) : findFont(value)?.id ?? fallback);

export const PAGE_MM = { A4: [210, 297], Letter: [215.9, 279.4] } as const;

const shell = (facts: FactSnapshot, content: ContentDoc, css: string, body: string) => `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:"><title>${cheerio.load("<i></i>", null, false)("i").text(`${facts.name || "Document"} ${content.kind === "letter" ? "cover letter" : "resume"}`).html()}</title><style>${css}</style></head><body>${body}</body></html>`;

/** What a layout has to find a place for. */
export const blocksFor = (content: ContentDoc, facts: FactSnapshot) => neededBlocks(content, { headline: Boolean(headlineOf(content, facts)), contact: contacts(facts, content.hiddenContacts).length > 0 });

async function buildFromLayout(design: Design, content: ContentDoc, facts: FactSnapshot, level: number, photo?: string): Promise<BoundPage> {
  const layout = completeLayout(design.layout!, content.kind, blocksFor(content, facts));
  const parts = { ...pageParts(design, content, facts), photo };
  const everything = JSON.stringify([parts, places(layout).flatMap(({ block }) => block.items ?? [])]);
  const opened = fitParams(design.params, level);
  const params = level < 0 ? { ...opened, size: Math.max(design.params.size, Math.min(opened.size, level < -3 ? 12 : 11.2)) } : opened;
  const composed = await compose({ layout, params, bodyFont: fontFor(fontId(params.bodyFont, "source-sans-3"), everything), headingFont: fontFor(fontId(params.headingFont, "source-sans-3"), everything), page: PAGE_MM[design.page], parts, level });
  const languageStyle = findBlock(layout, "languages")?.block.style;
  const languageParts = (text: string) => (languageStyle === "list" || languageStyle === "chips" ? text.split(/\s*[,;|]\s*/).filter(Boolean) : [text]);
  const required = [
    parts.name, parts.headline, ...parts.contacts.map((item) => item.text), ...(parts.letter ? [parts.letter.date, ...parts.letter.recipient, parts.letter.greeting, ...parts.letter.paragraphs, parts.letter.closing, parts.name] : []),
    ...Object.entries(parts.sections).flatMap(([id, view]) => [...(id === "languages" && view.text ? languageParts(view.text) : [view.text ?? ""]), ...(view.items ?? []).flatMap((item) => [item.title, item.org, item.location, item.dates, ...item.bullets])]),
  ].filter(Boolean);
  assertAll(required, composed.expected);
  const text = composed.expected.map((item) => item.text).join("\n");
  const faces = await fontFaces(composed.fonts, text);
  return {
    needsPanelTop: composed.needsPanelTop, expected: composed.expected, text, fonts: composed.fonts, running: composed.running ? { name: composed.running.name } : null,
    html: (panelTop = 0) => shell(facts, content, [composed.pageCss(panelTop), faces, "*{box-sizing:border-box;margin:0;padding:0}", composed.css, `:root{--gap:${params.gap}}`, LOCKED_CSS].join("\n"), composed.body),
  };
}

export async function buildPage(design: Design, content: ContentDoc, facts: FactSnapshot, level = 0, photo?: string): Promise<BoundPage> {
  if (design.layout) return buildFromLayout(design, content, facts, level, photo);
  const seed = getSeed(design.seed);
  const { body, expected } = bindLayout(design, content, facts);
  const text = expected.map((item) => item.text).join("\n");
  const params = fitParams(design.params, level);
  const bodyFont = fontFor(fontId(params.bodyFont, seed.params.bodyFont), text);
  const headingFont = fontFor(fontId(params.headingFont, seed.params.headingFont), text);
  const extra = FONT_IDS.filter((id) => design.css.includes(`"${FONTS[id].family}"`));
  const fonts = [...new Set([bodyFont, headingFont, ...extra])];
  const tint = params.tint || tintOf(params.accent);
  const [width, height] = PAGE_MM[design.page];
  const side = params.marginX.toFixed(2);
  const css = [
    `@page{size:${width}mm ${height}mm;margin:${params.marginY.toFixed(2)}mm 0}`,
    seed.bleed ? "@page:first{margin-top:0}" : "",
    await fontFaces(fonts, text),
    `:root{--accent:${params.accent};--accent-text:${readable(params.accent, tint)};--on-accent:${onColour(params.accent, params.ink)};--ink:${readable(params.ink, tint, 11)};--muted:${readable(params.muted, tint)};--tint:${tint};--font-body:${fontStack(bodyFont)};--font-heading:${fontStack(headingFont)};--size:${params.size}pt;--lh:${params.lineHeight};--gap:${params.gap};--mx:${side}mm;--my:${params.marginY.toFixed(2)}mm}`,
    BASE_CSS, kindCss(content.kind), seed.css, columnsCss(content.kind === "letter" ? 1 : design.columns), design.css, LOCKED_CSS,
  ].filter(Boolean).join("\n");
  const html = shell(facts, content, css, body);
  return { html: () => html, needsPanelTop: false, expected, text, fonts, running: null };
}
