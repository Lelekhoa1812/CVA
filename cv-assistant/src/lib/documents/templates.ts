import type { Design, DesignParams, DocumentKind, SectionId } from "./types";
import type { FontId } from "./font-catalog";
import { readRequest } from "./negation";

// Motivation vs Logic:
// Motivation: five clones with different accents felt rigid. A design should start from a real typographic idea and then bend to the request.
// Logic: each seed is a complete idea (type pairing, hierarchy, header, entry layout) written in the same small vocabulary of class names and
// variables. Size, spacing, colour, fonts and margins are variables, so fitting to a page or recolouring never needs a new design.

export type Seed = {
  id: string;
  name: string;
  /** Shown to the person and to the model. */
  description: string;
  params: Omit<DesignParams, "bodyFont" | "headingFont"> & { bodyFont: FontId; headingFont: FontId };
  columns: 1 | 2;
  order: SectionId[];
  sidebar: SectionId[];
  /** The header reaches the page edges, so the first page has no top margin. */
  bleed?: boolean;
  entry?: "standard" | "dates-first";
  css: string;
};

export const DEFAULT_ORDER: SectionId[] = ["summary", "experience", "projects", "education", "skills", "languages"];

export const LABELS: Record<SectionId, string> = {
  summary: "Profile", experience: "Experience", projects: "Projects", education: "Education", skills: "Skills", languages: "Languages",
};

/** Section names a model may choose. Any other name must come from the person's own message. */
export const APPROVED_LABELS: Record<SectionId, string[]> = {
  summary: ["Profile", "Summary", "About", "About me", "Professional summary", "Career summary", "Overview", "Introduction"],
  experience: ["Experience", "Work experience", "Professional experience", "Employment", "Employment history", "Career history", "Work history"],
  projects: ["Projects", "Selected projects", "Selected work", "Key projects", "Project work"],
  education: ["Education", "Study", "Qualifications", "Education and training"],
  skills: ["Skills", "Technical skills", "Key skills", "Core skills", "Tools", "Skills and tools", "Expertise"],
  languages: ["Languages", "Spoken languages"],
};

const HEAD = `<header class="head"><div class="ident"><h1 class="name" data-bind="name"></h1><p class="headline" data-if="headline" data-bind="headline"></p></div><ul class="contact" data-if="contact"><li data-each="contact"><a data-bind="text" data-href="href"></a></li></ul></header>`;
export const RESUME_LAYOUT = `<main class="page">${HEAD}<div class="cols"><div class="main" data-slot="main"></div><div class="side" data-slot="side"></div></div></main>`;
export const LETTER_LAYOUT = `<main class="page">${HEAD}<div class="letter" data-section="letter"><p class="date" data-bind="date"></p><div class="recipient" data-if="recipient"><p data-each="recipient" data-bind="text"></p></div><p class="greeting" data-bind="greeting"></p><div class="paras"><p class="para" data-each="paragraphs" data-bind="text"></p></div><div class="signoff"><p class="closing" data-bind="closing"></p><p class="signature" data-bind="signature"></p></div></div></main>`;

/** Letters read better a little larger than a resume. */
const LETTER_CSS = `.letter{font-size:1.07em}`;
export function kindCss(kind: DocumentKind): string {
  return kind === "letter" ? LETTER_CSS : "";
}

const LABEL = `<h2 class="label" data-bind="label"></h2>`;
const BULLETS = `<ul class="bullets" data-if="bullets"><li data-each="bullets" data-bind="text"></li></ul>`;
const WHO = `<div class="who"><h3 class="title" data-bind="title"></h3> <p class="org" data-if="org" data-bind="org"></p></div>`;
const META = `<div class="meta"><p class="dates" data-if="dates" data-bind="dates"></p> <p class="place" data-if="location" data-bind="location"></p></div>`;
const entry = (dated: boolean) => (dated
  ? `<article class="entry dated" data-each="items">${META}<div class="what">${WHO}${BULLETS}</div></article>`
  : `<article class="entry" data-each="items"><div class="entry-head">${WHO}${META}</div>${BULLETS}</article>`);
const PLAIN = `<article class="entry" data-each="items"><div class="entry-head">${WHO}</div>${BULLETS}</article>`;

export function sectionBlock(id: SectionId, entryLayout: Seed["entry"] = "standard"): string {
  const body = id === "summary" || id === "languages" ? `<p class="prose" data-bind="text"></p>`
    : id === "skills" ? `<div class="groups"><p class="group" data-each="groups"><span class="group-label" data-if="label" data-bind="label"></span> <span class="group-items" data-bind="text"></span></p></div>`
    : id === "projects" && entryLayout !== "dates-first" ? PLAIN
    : entry(entryLayout === "dates-first");
  return `<section class="section" data-section="${id}">${LABEL}<div class="body">${body}</div></section>`;
}

/** Shared structure. Sizes are in em, so everything follows --size. */
export const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
.page{font-family:var(--font-body);font-size:var(--size);line-height:var(--lh);color:var(--ink);padding:0 var(--mx)}
h1,h2,h3{font-size:inherit;font-weight:inherit}
ul{list-style:none}
a{color:inherit;text-decoration:none}
.name{font-family:var(--font-heading);font-weight:700;font-size:2.4em;line-height:1.12}
.headline{color:var(--muted);font-size:1.15em;margin-top:.15em}
.contact{display:flex;flex-wrap:wrap;gap:.1em 1.3em;color:var(--muted);font-size:.95em}
.contact a{overflow-wrap:anywhere}
.section{margin-top:calc(var(--gap)*1.45em)}
.main>.section:first-child,.side>.section:first-child{margin-top:0}
.cols{margin-top:calc(var(--gap)*1.45em)}
.label{font-family:var(--font-heading);font-weight:700;font-size:1.15em;line-height:1.25;color:var(--accent-text);margin-bottom:calc(var(--gap)*.5em)}
.entry{margin-top:calc(var(--gap)*.95em)}
.entry:first-child{margin-top:0}
.entry-head{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:1.6em}
.entry-head .meta{text-align:right}
.title{font-weight:700}
.meta{color:var(--muted);font-size:.95em;align-items:baseline}
.bullets{list-style:disc;padding-left:1.15em;margin-top:calc(var(--gap)*.28em)}
.bullets li{margin-top:calc(var(--gap)*.2em);padding-left:.15em}
.bullets li:first-child{margin-top:0}
.bullets li:only-child{list-style:none;margin-left:-1.15em;padding-left:0}
.group{margin-top:calc(var(--gap)*.28em)}
.group:first-child{margin-top:0}
.group-label{font-weight:700;margin-right:.35em}
.dated{display:grid;grid-template-columns:10.4em minmax(0,1fr);column-gap:1.4em}
.letter{margin-top:calc(var(--gap)*2.2em)}
.letter .recipient,.letter .greeting{margin-top:calc(var(--gap)*1.3em)}
.letter .para{margin-top:calc(var(--gap)*.85em)}
.letter .signoff{margin-top:calc(var(--gap)*1.3em)}
.letter .signature{margin-top:calc(var(--gap)*1.6em);font-weight:700}
`;

/** Applied last and marked important: page breaking, ligatures and colour printing are not up for discussion. */
export const LOCKED_CSS = `
*{font-variant-ligatures:none!important;font-feature-settings:normal!important;hyphens:manual!important;print-color-adjust:exact!important;-webkit-print-color-adjust:exact!important;overflow:visible!important;visibility:visible!important;opacity:1!important}
.label,.entry-head:not(:last-child),.who:not(:last-child){break-after:avoid!important}
.label,.entry-head,.who{break-inside:avoid!important}
.bullets li,.group,.head,.signoff,.recipient{break-inside:avoid!important}
.bullets li:first-child,.bullets li:last-child{break-before:avoid!important}
.closing{break-after:avoid!important}
p,li{orphans:2;widows:2;text-wrap:pretty}
`;

const TWO_COLUMNS = `
.cols{display:grid;grid-template-columns:minmax(0,1fr) 31%;column-gap:2em}
.side .entry-head{display:block}
.side .entry-head .meta{text-align:left}
.side .bullets{padding-left:1em}
.side .section{display:block}
.side .dated{display:block}
[data-section].section .body{padding-left:0}
`;

export function columnsCss(columns: 1 | 2): string {
  return columns === 2 ? TWO_COLUMNS : "";
}

const base = (values: Partial<DesignParams>): Omit<DesignParams, "bodyFont" | "headingFont"> => ({
  accent: "#1b2a4e", ink: "#1c2026", muted: "#555d68", tint: "", size: 10.5, lineHeight: 1.42, gap: 1, marginX: 20, marginY: 17, ...values,
});

export const SEEDS: Seed[] = [
  {
    id: "chancery", name: "Chancery", description: "Centred classic serif with fine double-ruled section names. Traditional: law, finance, government, academia.",
    params: { ...base({ accent: "#1f2a3d", size: 10.5, lineHeight: 1.42, marginX: 22 }), bodyFont: "gelasio", headingFont: "gelasio" }, columns: 1, order: DEFAULT_ORDER, sidebar: [],
    css: `
.head{text-align:center}
.name{font-weight:400;font-size:2.7em;letter-spacing:.01em}
.headline{font-style:italic;font-size:1.12em}
.contact{justify-content:center;margin-top:.6em}
.label{text-align:center;font-weight:400;font-size:1.05em;text-transform:uppercase;letter-spacing:.08em;border-top:.75pt solid var(--accent);border-bottom:.75pt solid var(--accent);padding:.24em 0 .2em;margin-bottom:calc(var(--gap)*.7em)}
.org{font-style:italic}
.dates{color:var(--ink)}
.place{font-style:italic}
.group{text-align:center}
[data-section="languages"] .prose{text-align:center}
.letter{border-top:.75pt solid var(--accent);padding-top:calc(var(--gap)*1.8em);margin-top:calc(var(--gap)*1.1em)}
.letter .signature{font-weight:400;font-size:1.2em}`,
  },
  {
    id: "ledger", name: "Ledger", description: "Swiss grid. Dates sit in their own left column, heavy black headings, one red accent. Design, product, consulting.",
    params: { ...base({ accent: "#c4161c", ink: "#141414", muted: "#5a5a5a", size: 9.8, lineHeight: 1.46, marginX: 18, marginY: 16 }), bodyFont: "libre-franklin", headingFont: "libre-franklin" }, columns: 1, order: DEFAULT_ORDER, sidebar: [], entry: "dates-first",
    css: `
.head{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:2em;align-items:end;border-top:5pt solid var(--accent);padding-top:.9em}
.name{font-size:3em;line-height:1;letter-spacing:-.03em}
.headline{font-size:1.2em;margin-top:.4em}
.contact{display:block;text-align:right;color:var(--ink)}
.label{color:var(--ink);font-size:1.25em;letter-spacing:-.01em;border-top:1.25pt solid var(--ink);padding-top:.4em}
.section{margin-top:calc(var(--gap)*1.6em)}
.org{color:var(--muted)}
[data-section="summary"] .body,[data-section="skills"] .body,[data-section="languages"] .body{padding-left:11.8em}
.letter{border-top:1.25pt solid var(--ink);padding-top:calc(var(--gap)*1.6em);margin-top:calc(var(--gap)*1.6em)}`,
  },
  {
    id: "harbour", name: "Harbour", description: "Full-width coloured header with the name reversed out, clean humanist sans below. Confident and modern: business, tech, operations.",
    params: { ...base({ accent: "#17375e", size: 10.5, lineHeight: 1.4, marginX: 19, marginY: 15 }), bodyFont: "source-sans-3", headingFont: "source-sans-3" }, columns: 1, order: DEFAULT_ORDER, sidebar: [], bleed: true,
    css: `
.head{background-color:var(--accent);color:var(--on-accent);margin:0 calc(var(--mx)*-1);padding:2.3em var(--mx) 1.7em}
.name{font-size:2.9em;letter-spacing:-.01em}
.headline{color:var(--on-accent);font-size:1.25em;margin-top:.1em}
.contact{color:var(--on-accent);margin-top:1em}
.label{font-size:1.3em;border-bottom:1pt solid var(--accent);padding-bottom:.12em}
.org{color:var(--accent-text);font-weight:600}
.dates{color:var(--ink);font-weight:600}`,
  },
  {
    id: "folio", name: "Folio", description: "Editorial. A very large display name, italic section names, warm clay accent and generous space. Creative, writing, communications, arts.",
    params: { ...base({ accent: "#a4452c", ink: "#26211d", muted: "#6a6058", size: 10.3, lineHeight: 1.5, gap: 1.08, marginX: 25, marginY: 20 }), bodyFont: "source-serif-4", headingFont: "fraunces" }, columns: 1, order: DEFAULT_ORDER, sidebar: [],
    css: `
.name{font-weight:400;font-size:4.3em;line-height:1;letter-spacing:-.03em}
.headline{font-family:var(--font-heading);font-style:italic;font-size:1.45em;color:var(--accent-text);margin-top:.25em}
.contact{margin-top:1.1em;padding-top:.7em;border-top:.6pt solid var(--ink)}
.label{font-weight:400;font-style:italic;font-size:1.75em;line-height:1.15}
.section{margin-top:calc(var(--gap)*1.85em)}
.title{font-size:1.06em}
.org{font-style:italic;color:var(--muted)}
.bullets{list-style:"–  "}
.bullets li::marker{color:var(--accent-text)}
.letter .signature{font-family:var(--font-heading);font-weight:400;font-size:1.5em;color:var(--accent-text)}`,
  },
  {
    id: "console", name: "Console", description: "Engineered sans with typewriter labels and dates, skills near the top. Software, data, engineering, research.",
    params: { ...base({ accent: "#0b6e4f", ink: "#17201d", muted: "#53605b", size: 9.9, lineHeight: 1.45, marginX: 19, marginY: 16 }), bodyFont: "ibm-plex-sans", headingFont: "ibm-plex-mono" }, columns: 1, order: ["summary", "skills", "experience", "projects", "education", "languages"], sidebar: [],
    css: `
.head{border-left:4pt solid var(--accent);padding-left:1.1em}
.name{font-weight:600;font-size:2.35em;letter-spacing:-.03em}
.headline{font-family:var(--font-heading);font-size:1.02em;color:var(--accent-text)}
.contact{margin-top:.6em}
.label{font-weight:600;font-size:1.02em;display:flex;align-items:center;gap:.8em}
.label::after{content:"";flex:1;height:.6pt;background-color:var(--accent)}
.dates{font-family:var(--font-heading);font-size:.93em;color:var(--ink)}
.org{color:var(--muted)}
.bullets{list-style:square}
.groups{background-color:var(--tint);padding:.7em .9em;border-radius:2pt}
.group-label{font-family:var(--font-heading);font-weight:600;font-size:.95em;color:var(--accent-text)}`,
  },
  {
    id: "margin", name: "Margin", description: "Section names hang in a quiet left margin while the content runs in one clean column. Calm and easy to scan: health, education, community, non-profit.",
    params: { ...base({ accent: "#5b2a52", ink: "#231f25", muted: "#645c66", size: 10.3, lineHeight: 1.46, marginX: 18, marginY: 18 }), bodyFont: "source-sans-3", headingFont: "lora" }, columns: 1, order: DEFAULT_ORDER, sidebar: [],
    css: `
.head{padding-left:9.4em}
.name{font-weight:600;font-size:2.7em;letter-spacing:-.01em}
.headline{font-family:var(--font-heading);font-style:italic;font-size:1.15em}
.contact{margin-top:.55em}
.section{display:grid;grid-template-columns:7.8em minmax(0,1fr);column-gap:1.6em;border-top:.6pt solid var(--accent);padding-top:calc(var(--gap)*.75em);margin-top:calc(var(--gap)*1.2em)}
.main>.section:first-child{margin-top:0}
.label{font-weight:600;font-size:1.08em;margin-bottom:0;line-height:1.35}
.org{color:var(--accent-text)}
.letter{padding-left:8.785em;border-top:.6pt solid var(--accent);padding-top:calc(var(--gap)*1.5em);margin-top:calc(var(--gap)*1.2em)}
.letter .signature{color:var(--accent-text)}`,
  },
  {
    id: "brief", name: "Brief", description: "Compact and practical with tinted heading bars. Fits a long history on few pages: trades, operations, admin, retail, defence.",
    params: { ...base({ accent: "#274c77", size: 10.4, lineHeight: 1.3, gap: 0.8, marginX: 16, marginY: 13 }), bodyFont: "carlito", headingFont: "carlito" }, columns: 1, order: DEFAULT_ORDER, sidebar: [],
    css: `
.head{display:grid;grid-template-columns:fit-content(62%) minmax(0,1fr);column-gap:2em;align-items:end;border-bottom:2pt solid var(--accent);padding-bottom:.5em}
.name{font-size:2.3em;color:var(--accent-text)}
.contact{justify-content:flex-end}
.label{background-color:var(--tint);border-left:3pt solid var(--accent);font-size:1.12em;padding:.16em .6em}
.who{display:flex;flex-wrap:wrap;column-gap:.6em}
.org{color:var(--muted)}
.meta{display:flex;gap:1em}
.entry-head .meta{flex-direction:row}
.dates{color:var(--ink)}`,
  },
  {
    id: "boardroom", name: "Boardroom", description: "Large Garamond capitals, wide margins and bronze rules. Senior and formal: executive, board, professional services.",
    params: { ...base({ accent: "#7a5a1e", ink: "#1f1d1a", muted: "#5f5a51", size: 11.6, lineHeight: 1.36, gap: 1.05, marginX: 26, marginY: 20 }), bodyFont: "eb-garamond", headingFont: "eb-garamond" }, columns: 1, order: DEFAULT_ORDER, sidebar: [],
    css: `
.head{border-bottom:2.5pt solid var(--accent);padding-bottom:.9em}
.name{font-weight:400;font-size:2.75em;text-transform:uppercase;letter-spacing:.06em}
.headline{font-size:1.2em;font-style:italic}
.contact{margin-top:.55em}
.label{font-weight:600;font-size:1.3em}
.section{border-top:.5pt solid var(--accent);padding-top:calc(var(--gap)*.8em);margin-top:calc(var(--gap)*1.1em)}
.main>.section:first-child{border-top:0 solid var(--accent);padding-top:0}
.title{font-weight:600;font-size:1.08em}
.org{font-style:italic}
.letter .signature{font-weight:400;font-size:1.25em}`,
  },
  {
    id: "atrium", name: "Atrium", description: "Two columns with skills and education in a tinted side panel. Only for people who ask for two columns; some application systems misread it.",
    params: { ...base({ accent: "#1f5b57", ink: "#1b2424", muted: "#52605f", size: 9.9, lineHeight: 1.44, marginX: 16, marginY: 16 }), bodyFont: "source-sans-3", headingFont: "libre-franklin" }, columns: 2, order: ["summary", "experience", "projects", "skills", "education", "languages"], sidebar: ["skills", "education", "languages"],
    css: `
.head{border-bottom:1pt solid var(--accent);padding-bottom:1em}
.name{font-size:2.7em;letter-spacing:-.02em;color:var(--accent-text)}
.contact{margin-top:.6em}
.label{font-size:1.12em}
.side{background-color:var(--tint);padding:1.2em 1.2em 1.4em;border-radius:3pt}
.org{color:var(--muted)}
.side .group-label{display:block}`,
  },
];

export const SEED_IDS = SEEDS.map((seed) => seed.id);
export function getSeed(id: string): Seed {
  return SEEDS.find((seed) => seed.id === id) ?? SEEDS[0];
}

export const PARAM_RANGES = { size: [9.5, 12.5], lineHeight: [1.2, 1.7], gap: [0.5, 2], marginX: [10, 34], marginY: [9, 30] } as const;

export function seedDesign(id: string, page: Design["page"] = "A4"): Design {
  const seed = getSeed(id);
  return { seed: seed.id, params: { ...seed.params }, columns: seed.columns, order: [...seed.order], sidebar: [...seed.sidebar], labels: {}, page, css: "", html: "" };
}

/** Picks a sensible first design from the words in the job and request. Only a starting point; any request can change it. */
export function suggestSeed(kind: DocumentKind, text: string): string {
  const value = text.toLowerCase();
  const rules: Array<[RegExp, string]> = [
    [/\b(software|developer|engineer(?:ing)?|data|devops|machine learning|scientist|cyber|cloud|backend|frontend|full.?stack)\b/, "console"],
    [/\b(director|chief|executive|board|head of|general manager|partner)\b/, "boardroom"],
    [/\b(designer|writer|editor|journalist|creative|artist|communications|curator|content)\b/, "folio"],
    [/\b(lawyer|legal|solicitor|paralegal|accountant|auditor|finance|bank|government|policy|academic|lecturer)\b/, "chancery"],
    [/\b(nurse|teacher|health|care|community|social worker|support worker|counsellor|psychologist)\b/, "margin"],
    [/\b(electrician|driver|warehouse|retail|admin|reception|trade|mechanic|chef|labourer|technician|operator)\b/, "brief"],
    [/\b(product|consultant|consulting|architect|strategy)\b/, "ledger"],
  ];
  return rules.find(([pattern]) => pattern.test(value))?.[1] ?? "harbour";
}

/** The starting design for a look that has a character of its own. Null when the request only adjusts what is there. */
export function seedForLook(request: string): string | null {
  const looks: Array<[RegExp, string]> = [
    [/\b(novel|book|bookish|literary|letterpress|old.?style)\b/i, "chancery"],
    [/\b(magazine|editorial|journal)\b/i, "folio"],
    [/\b(terminal|command line|typewriter|monospace(?:d)? look)\b/i, "console"],
  ];
  return looks.find(([pattern]) => { const at = request.search(pattern); return at >= 0 && readRequest(request.replace(/’/g, "'"), at).reading === "asked"; })?.[1] ?? null;
}
