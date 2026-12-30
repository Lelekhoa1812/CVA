import { PDFDocument, StandardFonts, rgb, type PDFPage, type RGB } from 'pdf-lib';
import { generateJsonSafe, getModel } from '@/lib/ai';
import { dataBlock } from '@/lib/prompt-data';
import { triageCvItems } from '@/lib/jev/profile-decisions';
import { redactionContextFromProfile } from '@/lib/jev/redact';
import { inventedFigures, keepOriginalIfInvented } from '@/lib/resume/grounding';
import { cleanPdfText, findUnsupportedScripts, isStandardFontSafe, PdfTextError } from '@/lib/resume/pdf-text';
import { embedNotoSansFonts } from '@/app/api/resume/embed-noto-sans-fonts';
import { drawScriptText, embedScriptFont, plainScriptFont, ScriptFont } from '@/lib/resume/script-font';
import { formatResumeSkillsParagraph, resolveResumeSkillsText } from '@/lib/resume/skills';
import { packItemsIntoLines, stripMarkdownForPdf, wrapTextLines } from '@/app/api/resume/pdf-layout';
import { splitSentences } from '@/lib/text/sentences';
import { reportFailure } from '@/lib/report';

export type ResumeTemplateId = 'style1' | 'style2' | 'style3' | 'style4' | 'style5';

type Project = { name?: string; summary?: string; description?: string };
type Experience = { companyName?: string; role?: string; location?: string; summary?: string; description?: string; timeFrom?: string; timeTo?: string };

export type ResumePdfProfile = {
  /** A line under the name. Only the Documents basic layout sends one; a saved profile has no such field. */
  pageHeadline?: string;
  name?: string;
  major?: string;
  school?: string;
  studyPeriod?: string;
  email?: string;
  workEmail?: string;
  phone?: string;
  website?: string;
  linkedin?: string;
  profileSummary?: string;
  skills?: string;
  languages?: string;
  projects?: Project[];
  experiences?: Experience[];
};

type StylePreferences = { textSize?: 'auto' | 'large' | 'small'; accentColor?: 'black' | 'dark-blue' | 'dark-gray' | 'crimson' | 'dark-green' };

export type ResumeRenderRequest = {
  skills?: string;
  selectedProjects: number[];
  selectedExperiences: number[];
  enhance?: boolean;
  stylePreferences?: StylePreferences | null;
  contentEnhancementData?: Record<string, string>;
  jobDescription?: string;
  autoFit?: boolean;
  /** Only the Documents basic layout asks for Letter. Resume Lab prints A4. */
  paper?: keyof typeof PAGES;
};

type DensityPreset = { key: 'professional' | 'compact' | 'micro'; marginX: number; marginY: number; nameSize: number; contactSize: number; sectionSize: number; titleSize: number; metaSize: number; bodySize: number; lineHeight: number; sectionGap: number; itemGap: number; bulletGap: number; maxExperienceBullets: number; maxProjectBullets: number };
type CandidateItem = { type: 'experience' | 'project'; index: number; title: string; subtitle: string; meta: string; body: string; weight: number };
type Fonts = { regular: ScriptFont; bold: ScriptFont; italic: ScriptFont; usingTimes: boolean };
type RenderAttempt = { bytes: Uint8Array; pageCount: number; lastPageFillRatio: number; density: DensityPreset; items: CandidateItem[]; usingTimes: boolean };
type PreparedNarrative = { summary: string; skills: string };
type LastPageStretch = { page: number; gap: number; leading: number };
type DrawContext = ReturnType<typeof createDrawContext>;

export type ResumePdfResult = {
  bytes: Uint8Array;
  telemetry: { pageCount: number; density: string; atsScore: number; selectedExperiences: number; selectedProjects: number; finalItemCount: number; lastPageFillRatio: number; usingTimes: boolean; truncatedToTwoPages: boolean; leftOut: string };
};

const PAGES = { A4: [595.28, 841.89], Letter: [612, 792] } as const;
const MAX_PAGES = 2;
const TARGET_MIN_LAST_PAGE_FILL = 0.60;
// A short last page is spread out (gaps between blocks and line spacing only) up to this fill, using the first step that fits.
const STRETCH_TARGET_FILL = 0.92;
// Block gaps may grow further than line spacing, which stays within a readable leading.
const STRETCH_STEPS: { gap: number; leading: number }[] = [
  { gap: 1.25, leading: 1.1 }, { gap: 1.5, leading: 1.15 }, { gap: 1.75, leading: 1.2 }, { gap: 2, leading: 1.25 }, { gap: 2.5, leading: 1.3 },
];
const NEARLY_EMPTY_PAGE = 0.15;
const HEADING_LIFT = 6;
const INK = rgb(0.055, 0.055, 0.055);
const MUTED = rgb(0.30, 0.30, 0.30);
const RULE = rgb(0.55, 0.55, 0.55);
const SOFT = rgb(0.955, 0.955, 0.955);
const PALE = rgb(0.982, 0.982, 0.982);
const WHITE = rgb(1, 1, 1);

const MIN_BODY = 9.5;
const MIN_CONTACT = 7.5;
const DENSITIES: DensityPreset[] = [
  { key: 'professional', marginX: 30, marginY: 24, nameSize: 18, contactSize: MIN_CONTACT, sectionSize: 11, titleSize: 10.2, metaSize: 8.4, bodySize: MIN_BODY, lineHeight: 12.2, sectionGap: 4.2, itemGap: 2.8, bulletGap: 1, maxExperienceBullets: 4, maxProjectBullets: 3 },
  { key: 'compact', marginX: 26, marginY: 20, nameSize: 17, contactSize: MIN_CONTACT, sectionSize: 10.6, titleSize: 10, metaSize: 8.2, bodySize: MIN_BODY, lineHeight: 11.6, sectionGap: 3.2, itemGap: 2, bulletGap: 0.6, maxExperienceBullets: 4, maxProjectBullets: 2 },
  { key: 'micro', marginX: 22, marginY: 18, nameSize: 16, contactSize: MIN_CONTACT, sectionSize: 10.2, titleSize: 9.7, metaSize: 8, bodySize: MIN_BODY, lineHeight: 11.2, sectionGap: 2.4, itemGap: 1.5, bulletGap: 0.4, maxExperienceBullets: 3, maxProjectBullets: 2 },
];

function normalizeInline(value?: string | null) {
  return cleanPdfText(value).replace(/[—–]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
}

function normalizeBody(value?: string | null) {
  return cleanPdfText(value).replace(/\r\n/g, '\n').replace(/[—–]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\n{3,}/g, '\n\n').trim();
}

function accentColor(key?: string): RGB {
  if (key === 'dark-blue') return rgb(0.06, 0.16, 0.33);
  if (key === 'dark-gray') return rgb(0.16, 0.16, 0.16);
  if (key === 'crimson') return rgb(0.48, 0.06, 0.10);
  if (key === 'dark-green') return rgb(0.05, 0.26, 0.14);
  return rgb(0.04, 0.04, 0.04);
}

function tintFromAccent(accent: RGB) {
  return rgb(Math.min(0.97, 0.86 + accent.red * 0.10), Math.min(0.97, 0.86 + accent.green * 0.10), Math.min(0.97, 0.86 + accent.blue * 0.10));
}

/** The same setting with everything `factor` times as large. Names and margins grow less than the text. */
function enlarged(preset: DensityPreset, factor: number): DensityPreset {
  const grown = { ...preset, nameSize: preset.nameSize * Math.min(factor, 1.25), marginX: preset.marginX * Math.min(factor, 1.3), marginY: preset.marginY * Math.min(factor, 1.3) };
  for (const key of ['contactSize', 'sectionSize', 'titleSize', 'metaSize', 'bodySize', 'lineHeight', 'sectionGap', 'itemGap', 'bulletGap'] as const) grown[key] = preset[key] * factor;
  grown.bodySize = Math.min(10, grown.bodySize);
  grown.contactSize = Math.max(MIN_CONTACT, grown.contactSize);
  return grown;
}
/** Every setting with all lines first. The line limits apply only when no setting fits the whole text on two pages. */
const SETTINGS: DensityPreset[] = [...DENSITIES.map((preset) => ({ ...preset, maxExperienceBullets: Infinity, maxProjectBullets: Infinity })), ...DENSITIES];

/** Body text up to 10 points. */
const LARGER = [10 / 9.5];

function splitBulletSource(text: string): string[] {
  const body = normalizeBody(text);
  const plain = stripMarkdownForPdf(body);
  if (!plain) return [];
  const lineBullets = plain.split(/\n+/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  if (lineBullets.length > 1) return lineBullets;
  // A hyphen inside the line marks a new bullet only when the line opened with one. Otherwise it is a dash in the person's sentence.
  const marked = plain.replace(/\s+•\s+/g, '\n');
  const markerBullets = (/^\s*-\s/.test(body) ? marked.replace(/\s+-\s+(?=[A-Z])/g, '\n') : marked).split('\n').map((line) => line.trim()).filter(Boolean);
  return markerBullets.length > 1 ? markerBullets : splitSentences(lineBullets[0]);
}

function splitBullets(text: string, maxBullets: number) {
  return splitBulletSource(text).slice(0, maxBullets);
}

/** Whole sentences up to about `maxWords`. The first is always kept, so nothing is cut in the middle. */
function compactSentences(text: string, maxWords: number) {
  const kept: string[] = [];
  let words = 0;
  for (const sentence of splitSentences(normalizeInline(text))) {
    words += sentence.split(' ').length;
    if (kept.length && words > maxWords) break;
    kept.push(sentence);
  }
  return kept.join(' ');
}

/** The skills from a model's list that the person's own text contains, so a skill they never claimed cannot be printed. */
function supportedSkills(list: string, evidence: string) {
  const tokens = (value: string) => value.toLowerCase().match(/[\p{L}\p{N}+#]+/gu) || [];
  const known = new Set(tokens(evidence));
  return formatResumeSkillsParagraph(list).split(', ').filter((item) => { const words = tokens(item); return words.length > 0 && words.every((word) => known.has(word)); }).join(', ');
}

/** Every skill in `preferred`, then every written skill it does not already name, ordered for the job. None is left off. */
function rankSkills(preferred: string, written: string, jobDescription?: string) {
  const seen = new Set<string>();
  const sourceItems = [preferred, written].flatMap((text) => formatResumeSkillsParagraph(text).split(/[,;\n]+/)).map((item) => normalizeInline(item)).filter((item) => {
    const key = item.toLowerCase();
    if (!item || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const jd = (jobDescription || '').toLowerCase();
  const scored = sourceItems.map((item, index) => {
    const tokens = item.toLowerCase().match(/[a-z][a-z0-9+#.\-]{2,}/g) || [];
    const score = tokens.reduce((total, token) => total + (jd.includes(token) ? 4 : 0), 0) + Math.max(0, 16 - index * 0.08);
    return { item, score };
  }).sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.item).join(', ');
}

function contactParts(profile: ResumePdfProfile) {
  const preferredEmail = normalizeInline(profile.workEmail) || normalizeInline(profile.email);
  return [preferredEmail, profile.phone, profile.website, profile.linkedin].map((item) => normalizeInline(item)).filter(Boolean);
}

/** Contact lines that keep each address whole unless it is wider than the line. */
function contactLines(profile: ResumePdfProfile, fonts: Fonts, preset: DensityPreset, width: number) {
  return packItemsIntoLines(contactParts(profile), fonts.regular, preset.contactSize, width, ' | ');
}

function deriveKeywords(jobDescription?: string) {
  const stop = new Set(['and', 'the', 'for', 'with', 'you', 'our', 'will', 'are', 'this', 'that', 'from', 'have', 'has', 'your', 'role', 'work', 'team', 'job', 'about', 'into', 'using', 'use', 'their', 'they', 'who', 'can', 'all', 'more', 'such', 'than', 'then', 'been', 'but', 'not', 'we', 'as', 'in', 'on', 'to', 'of', 'a', 'an', 'is', 'be', 'or', 'at', 'by']);
  return [...new Set((jobDescription || '').toLowerCase().match(/[a-z][a-z0-9+#.\-]{2,}/g)?.filter((word) => !stop.has(word)) || [])].slice(0, 70);
}

function scoreAts(text: string, jobDescription?: string, pages = 1) {
  const keywords = deriveKeywords(jobDescription);
  if (!keywords.length) return pages <= 2 ? 84 : 62;
  const body = text.toLowerCase();
  const matched = keywords.filter((keyword) => body.includes(keyword));
  const coverage = matched.length / keywords.length;
  const pagePenalty = pages > 2 ? 25 : 0;
  return Math.max(0, Math.min(100, Math.round(52 + coverage * 48 - pagePenalty)));
}

function experienceItem(experience: Experience, index: number, body: string | undefined, weight: number): CandidateItem {
  const role = normalizeInline(experience.role);
  const company = normalizeInline(experience.companyName);
  const subtitle = [role ? company : '', normalizeInline(experience.location)].filter(Boolean).join(' · ');
  const from = normalizeInline(experience.timeFrom);
  const to = normalizeInline(experience.timeTo);
  // A start with no end date is a job still held, so it reads Present.
  const meta = from && to ? `${from} - ${to}` : from ? `${from} - Present` : to;
  return { type: 'experience', index, title: role || company, subtitle, meta, body: normalizeBody(body || experience.description || experience.summary), weight };
}

function projectItem(project: Project, index: number, body: string | undefined, weight: number): CandidateItem {
  return { type: 'project', index, title: normalizeInline(project.name), subtitle: '', meta: '', body: normalizeBody(body || project.description || project.summary), weight };
}

function collectItems(args: { profile: ResumePdfProfile; request: ResumeRenderRequest; enhancedProjects: Record<number, string>; enhancedExperiences: Record<number, string> }) {
  const edited = args.request.contentEnhancementData || {};
  const experiences = (args.profile.experiences || []).map((experience, index) => experienceItem(experience, index, edited[`experience-${index}`] || args.enhancedExperiences[index], 1000 - index)).filter(({ index }) => args.request.selectedExperiences.includes(index));
  const projects = (args.profile.projects || []).map((project, index) => projectItem(project, index, edited[`project-${index}`] || args.enhancedProjects[index], 410 - index)).filter(({ index }) => args.request.selectedProjects.includes(index));
  return [...experiences, ...projects].filter((item) => item.title || item.body);
}

function collectBackfillItems(profile: ResumePdfProfile, selected: CandidateItem[]) {
  const selectedKeys = new Set(selected.map((item) => `${item.type}-${item.index}`));
  const experiences = (profile.experiences || []).map((experience, index) => experienceItem(experience, index, undefined, 860 - index));
  const projects = (profile.projects || []).map((project, index) => projectItem(project, index, undefined, 300 - index));
  return [...experiences, ...projects].filter((item) => !selectedKeys.has(`${item.type}-${item.index}`) && (item.title || item.body)).sort((a, b) => b.weight - a.weight);
}

async function maybeEnhanceContent(args: { profile: ResumePdfProfile; request: ResumeRenderRequest }) {
  const enhancedProjects: Record<number, string> = {};
  const enhancedExperiences: Record<number, string> = {};
  let enhancedSkills: string | undefined;
  if (!args.request.enhance) return { enhancedSkills, enhancedProjects, enhancedExperiences };
  try {
    const model = getModel('hard');
    const jd = args.request.jobDescription ? `\n${dataBlock('Target job description', args.request.jobDescription, 15_000)}` : '';
    async function improve(prompt: string) {
      const res = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: AbortSignal.timeout(40_000) });
      return res.response.text().trim();
    }
    // Side by side, a few at a time: one after another, a long resume ran past the route's time limit. One failure keeps the rest.
    const tasks: (() => Promise<void>)[] = [];
    if (args.request.skills) tasks.push(async () => { enhancedSkills = await improve(`Rewrite these resume skills into one dense ATS-friendly comma-separated line. Prioritize JD-matching skills already supported by the source. Do not invent technologies.${jd}\n${dataBlock('Skills', args.request.skills!, 4_000)}`); });
    for (const idx of args.request.selectedExperiences) {
      const experience = args.profile.experiences?.[idx];
      const source = experience?.description || experience?.summary || '';
      if (!experience || !source.trim()) continue;
      tasks.push(async () => { enhancedExperiences[idx] = keepOriginalIfInvented(source, await improve(`Rewrite this work experience into 4 strong, dense resume bullets for the target role. Preserve supported technologies, ownership, scope, outcomes, and qualities. Never say the person led or managed anything unless the source does. Do not invent employers, metrics, credentials, or technologies. Return newline bullets only.${jd}\nCompany: ${experience.companyName || ''}\nRole: ${experience.role || ''}\nLocation: ${experience.location || ''}\n${dataBlock('Source', source, 8_000)}`), experience.role).text; });
    }
    for (const idx of args.request.selectedProjects) {
      const project = args.profile.projects?.[idx];
      const source = project?.description || project?.summary || '';
      if (!project || !source.trim()) continue;
      tasks.push(async () => { enhancedProjects[idx] = keepOriginalIfInvented(source, await improve(`Rewrite this project into 2-3 strong resume bullets for the target role. Preserve supported facts and technical stack. Return newline bullets only.${jd}\nProject: ${project.name || ''}\nSource:\n${source}`)).text; });
    }
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let task = tasks.shift(); task; task = tasks.shift()) await task().catch((error) => reportFailure('resume-coaching', error, { step: 'One part kept its own wording' }));
    }));
  } catch (error) {
    reportFailure('resume-coaching', error, { step: 'Shared resume enhancement skipped' });
  }
  return { enhancedSkills, enhancedProjects, enhancedExperiences };
}

/** What the person wrote, cut to size. With no summary in the profile there is no summary on the page. */
function ownNarrative(profile: ResumePdfProfile, request: ResumeRenderRequest, enhancedSkills?: string): PreparedNarrative {
  const written = resolveResumeSkillsText(request.skills, profile.skills);
  return { summary: compactSentences(profile.profileSummary || '', 58), skills: rankSkills(supportedSkills(enhancedSkills || '', written), written, request.jobDescription) };
}

async function maybePrepareNarrative(args: { profile: ResumePdfProfile; request: ResumeRenderRequest; enhancedSkills?: string; items: CandidateItem[] }): Promise<PreparedNarrative> {
  const fallback = ownNarrative(args.profile, args.request, args.enhancedSkills);
  if (!args.request.jobDescription || (!args.request.autoFit && !args.request.enhance)) return fallback;
  const evidence = JSON.stringify({ profileSummary: args.profile.profileSummary, skills: resolveResumeSkillsText(args.request.skills, args.profile.skills), selectedItems: args.items.map((item) => ({ type: item.type, title: item.title, body: item.body })) });
  try {
    const raw = await generateJsonSafe('easy', `You are a senior resume editor. Build compact resume Summary and Skills content matching the JD while staying truthful to candidate evidence.
Return strict JSON: {"summary":"2 concise sentences, max 58 words", "skills":"comma-separated skills, most relevant first"}
Rules:
- Do not invent jobs, credentials, technologies, metrics, employers, or achievements.
- Prioritize skills and qualities required by the JD only if they are supported by the candidate evidence.
- Summary must be compact and desirable, not a long keyword dump. It rewrites profileSummary; when that is empty, return an empty summary.
${dataBlock('Job description', args.request.jobDescription, 15_000)}\nCandidate evidence:\n${evidence}`);
    const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
    const summary = typeof source.summary === 'string' ? compactSentences(source.summary, 58) : '';
    const skills = typeof source.skills === 'string' ? supportedSkills(source.skills, [args.request.skills, args.profile.skills, ...args.items.flatMap((item) => [item.title, item.body])].join(' ')) : '';
    return {
      summary: fallback.summary && summary && !inventedFigures(evidence, summary).length ? summary : fallback.summary,
      skills: skills ? rankSkills(skills, fallback.skills, args.request.jobDescription) : fallback.skills,
    };
  } catch {
    return fallback;
  }
}

async function embedResumeFonts(pdf: PDFDocument, textCorpus: string): Promise<Fonts> {
  if (isStandardFontSafe(textCorpus)) {
    const [regular, bold, italic] = await Promise.all([pdf.embedFont(StandardFonts.TimesRoman), pdf.embedFont(StandardFonts.TimesRomanBold), pdf.embedFont(StandardFonts.TimesRomanItalic)]);
    return { regular: plainScriptFont(regular), bold: plainScriptFont(bold), italic: plainScriptFont(italic), usingTimes: true };
  }
  const fonts = await embedNotoSansFonts(pdf, { subset: true });
  const missing = findUnsupportedScripts(textCorpus, new Set(fonts.regular.getCharacterSet()));
  if (missing.length) throw new PdfTextError(missing);
  const regular = await embedScriptFont(pdf, fonts.regular, textCorpus, 400);
  const bold = await embedScriptFont(pdf, fonts.bold, textCorpus, 700);
  return { regular, bold, italic: regular, usingTimes: false };
}

function drawText(page: PDFPage, text: string, x: number, y: number, size: number, font: ScriptFont, color = INK) {
  drawScriptText(page, font, normalizeInline(text), { x, y, size, color });
}

function drawRule(page: PDFPage, x1: number, x2: number, y: number, color: RGB, thickness = 0.5) {
  page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness, color });
}

function drawJustifiedLine(page: PDFPage, line: string, x: number, y: number, width: number, size: number, font: ScriptFont, color: RGB, justify: boolean) {
  const clean = normalizeInline(line);
  const words = clean.split(/\s+/).filter(Boolean);
  if (!justify || words.length < 2) { drawText(page, clean, x, y, size, font, color); return; }
  const textWidth = font.widthOfTextAtSize(clean, size);
  if (textWidth >= width || width - textWidth > 35) { drawText(page, clean, x, y, size, font, color); return; }
  const wordsWidth = words.reduce((total, word) => total + font.widthOfTextAtSize(word, size), 0);
  const gap = (width - wordsWidth) / (words.length - 1);
  let cursor = x;
  for (const word of words) { drawText(page, word, cursor, y, size, font, color); cursor += font.widthOfTextAtSize(word, size) + gap; }
}

function measureParagraphHeight(text: string, font: ScriptFont, size: number, width: number, lineHeight: number) {
  const paragraphs = normalizeBody(text).split(/\n\s*\n/).map((block) => normalizeInline(block)).filter(Boolean);
  return paragraphs.reduce((height, paragraph) => height + wrapTextLines(paragraph, font, size, width).length * lineHeight, 0);
}

function measureBulletsHeight(text: string, fonts: Fonts, preset: DensityPreset, width: number, maxBullets: number) {
  const bulletSize = preset.bodySize;
  const indent = fonts.regular.widthOfTextAtSize('• ', bulletSize) + 3;
  return splitBullets(text, maxBullets).reduce((height, bullet) => {
    const lines = wrapTextLines(normalizeInline(bullet), fonts.regular, bulletSize, Math.max(width - indent, 80));
    return height + lines.length * preset.lineHeight + preset.bulletGap;
  }, 0);
}

type TitleLayout = { title: string[]; meta: string; metaWidth: number; below: string[]; height: number };

/** Dates sit at the right of the title when they are short, and on their own line when they are not. Everything wraps. */
function layoutTitle(item: CandidateItem, fonts: Fonts, preset: DensityPreset, width: number): TitleLayout {
  const metaWidth = fonts.italic.widthOfTextAtSize(item.meta, preset.metaSize);
  const beside = Boolean(item.title && item.meta) && metaWidth <= width * 0.4;
  const title = wrapTextLines(item.title, fonts.bold, preset.titleSize, beside ? width - metaWidth - 12 : width);
  const below = [item.subtitle, beside ? '' : item.meta].flatMap((text) => wrapTextLines(text, fonts.italic, preset.metaSize, width));
  return { title, meta: beside ? item.meta : '', metaWidth, below, height: title.length * (preset.titleSize + 1.1) + below.length * (preset.metaSize + 0.5) };
}

function measureItemHeight(item: CandidateItem, fonts: Fonts, preset: DensityPreset, width: number) {
  const maxBullets = item.type === 'experience' ? preset.maxExperienceBullets : preset.maxProjectBullets;
  return layoutTitle(item, fonts, preset, width).height + measureBulletsHeight(item.body, fonts, preset, width - 1.5, maxBullets);
}

function createDrawContext(args: { pdf: PDFDocument; fonts: Fonts; preset: DensityPreset; accent: RGB; size: readonly [number, number]; stretch?: LastPageStretch }) {
  const [width, height] = args.size;
  let page = args.pdf.addPage([width, height]);
  let pageNumber = 1;
  const left = args.preset.marginX;
  const right = width - args.preset.marginX;
  const top = height - args.preset.marginY;
  const bottom = args.preset.marginY;
  let y = top;
  // Boxed content is measured before it is drawn, so only unboxed spacing grows; the words never change.
  let boxed = false;
  /** On the stretched page, the space between blocks and the line spacing outside boxes grow. */
  function scaled(value: number, factor: (stretch: LastPageStretch) => number) { return args.stretch && !boxed && pageNumber === args.stretch.page ? value * factor(args.stretch) : value; }
  function gap(value: number) { return scaled(value, (stretch) => stretch.gap); }
  function leading(value: number) { return scaled(value, (stretch) => stretch.leading); }
  function newPage() { page = args.pdf.addPage([width, height]); pageNumber += 1; y = top; }
  /** Starts a new page when `height` does not fit. A block taller than a page flows on from where it is. */
  function ensure(height: number) { if (y - height < bottom && height <= top - bottom) newPage(); }
  function paragraph(text: string, x: number, width: number, size = args.preset.bodySize, font = args.fonts.regular, color = INK, lineHeight = args.preset.lineHeight) {
    const paragraphs = normalizeBody(text).split(/\n\s*\n/).map((block) => normalizeInline(block)).filter(Boolean);
    for (const block of paragraphs) {
      const lines = wrapTextLines(block, font, size, width);
      for (let i = 0; i < lines.length; i += 1) { ensure(leading(lineHeight)); drawJustifiedLine(page, lines[i], x, y, width, size, font, color, i < lines.length - 1); y -= leading(lineHeight); }
    }
  }
  function bullets(text: string, x: number, width: number, maxBullets: number) {
    const bulletSize = args.preset.bodySize;
    const marker = '•';
    const indent = args.fonts.regular.widthOfTextAtSize(`${marker} `, bulletSize) + 3;
    for (const bullet of splitBullets(text, maxBullets)) {
      const lines = wrapTextLines(normalizeInline(bullet), args.fonts.regular, bulletSize, Math.max(width - indent, 80));
      if (!lines.length) continue;
      ensure(lines.length * leading(args.preset.lineHeight) + gap(args.preset.bulletGap));
      drawText(page, marker, x, y, bulletSize, args.fonts.regular, INK);
      for (let i = 0; i < lines.length; i += 1) { ensure(leading(args.preset.lineHeight)); drawJustifiedLine(page, lines[i], x + indent, y, width - indent, bulletSize, args.fonts.regular, INK, i < lines.length - 1); y -= leading(args.preset.lineHeight); }
      y -= gap(args.preset.bulletGap);
    }
  }
  /** `keep` is the height of what follows, so a heading is never left alone at the foot of a page. */
  function section(title: string, x = left, width = right - left, rule = true, keep = args.preset.lineHeight) {
    const headingHeight = args.preset.sectionSize + args.preset.titleSize + args.preset.sectionGap * 2 + 5;
    ensure(headingHeight + keep <= top - bottom ? headingHeight + keep : headingHeight);
    // The rule sits close under its heading, and the spare room goes above it.
    y -= gap(args.preset.sectionGap) + HEADING_LIFT;
    drawText(page, title, x, y, args.preset.sectionSize, args.fonts.bold, args.accent);
    y -= args.preset.sectionSize + 1.8 - HEADING_LIFT;
    if (rule) drawRule(page, x, x + width, y, args.accent, 0.55);
    y -= Math.max(args.preset.titleSize + 1.2, args.preset.bodySize + 1.2, gap(args.preset.sectionGap) + 3.5);
  }
  /** Draws a filled box with its top at `y`, then moves on so the next heading or box starts clear of its lower edge. */
  function box(x: number, topY: number, width: number, height: number, color: RGB, draw: () => void) {
    page.drawRectangle({ x, y: topY - height, width, height, color, borderColor: RULE, borderWidth: 0.25 });
    boxed = true;
    try { draw(); } finally { boxed = false; }
    y = topY - height - gap(args.preset.sectionSize);
  }
  return { get page() { return page; }, get y() { return y; }, set y(value: number) { y = value; }, get pageNumber() { return pageNumber; }, left, right, top, bottom, width: right - left, ensure, newPage, gap, leading, paragraph, bullets, section, box };
}

type NameLayout = { lines: string[]; size: number; height: number };

/** A long name is drawn smaller, down to 72% of its size, and then wraps. */
function layoutName(profile: ResumePdfProfile, font: ScriptFont, size: number, width: number): NameLayout {
  const name = normalizeInline(profile.name);
  const fitted = Math.max(size * 0.72, Math.min(size, (size * width * 0.999) / Math.max(1, font.widthOfTextAtSize(name, size))));
  const lines = wrapTextLines(name, font, fitted, width);
  return { lines, size: fitted, height: lines.length * (fitted + 1.5) };
}

type Align = 'left' | 'center' | 'right';

/** Draws lines from the baseline `y` down and returns the next baseline. */
function drawLines(page: PDFPage, lines: string[], x: number, y: number, width: number, font: ScriptFont, size: number, step: number, color: RGB, align: Align = 'left') {
  for (const line of lines) {
    const spare = align === 'left' ? 0 : (width - font.widthOfTextAtSize(line, size)) / (align === 'center' ? 2 : 1);
    drawText(page, line, x + spare, y, size, font, color);
    y -= step;
  }
  return y;
}

function drawHeaderClassic(ctx: DrawContext, profile: ResumePdfProfile, fonts: Fonts, preset: DensityPreset, accent: RGB) {
  const name = layoutName(profile, fonts.bold, preset.nameSize, ctx.width);
  ctx.y = drawLines(ctx.page, name.lines, ctx.left, ctx.y, ctx.width, fonts.bold, name.size, name.size + 1.5, accent, 'center');
  const headline = wrapTextLines(normalizeInline(profile.pageHeadline), fonts.regular, preset.contactSize + 1, ctx.width);
  ctx.y = drawLines(ctx.page, headline, ctx.left, ctx.y, ctx.width, fonts.regular, preset.contactSize + 1, preset.contactSize + 2.4, INK, 'center');
  ctx.y = drawLines(ctx.page, contactLines(profile, fonts, preset, ctx.width), ctx.left, ctx.y, ctx.width, fonts.regular, preset.contactSize, preset.contactSize + 1.2, MUTED, 'center');
  ctx.y -= 2.5;
  drawRule(ctx.page, ctx.left, ctx.right, ctx.y, accent, 0.55);
  ctx.y -= Math.max(preset.bodySize + 1.2, 7.8);
}

function drawHeaderLeft(ctx: DrawContext, profile: ResumePdfProfile, fonts: Fonts, preset: DensityPreset, accent: RGB) {
  const contact = contactLines(profile, fonts, preset, Math.min(260, ctx.width * 0.48));
  const contactWidth = Math.max(0, ...contact.map((line) => fonts.regular.widthOfTextAtSize(line, preset.contactSize)));
  const name = layoutName(profile, fonts.bold, preset.nameSize, ctx.width - (contactWidth ? contactWidth + 14 : 0));
  const nameEnd = drawLines(ctx.page, name.lines, ctx.left, ctx.y, ctx.width, fonts.bold, name.size, name.size + 1.5, accent);
  const contactEnd = drawLines(ctx.page, contact, ctx.left, ctx.y, ctx.width, fonts.regular, preset.contactSize, preset.contactSize + 1.2, MUTED, 'right');
  ctx.y = Math.min(nameEnd - 3.5, contactEnd);
  drawRule(ctx.page, ctx.left, ctx.right, ctx.y, accent, 0.7);
  ctx.y -= 8;
}

function drawTitleLine(ctx: DrawContext, fonts: Fonts, preset: DensityPreset, item: CandidateItem, x: number, width: number, accent: RGB) {
  const layout = layoutTitle(item, fonts, preset, width);
  ctx.ensure(layout.height);
  const top = ctx.y;
  ctx.y = drawLines(ctx.page, layout.title, x, top, width, fonts.bold, preset.titleSize, preset.titleSize + 1.1, accent);
  // Drawn after the title, so a program that reads the text gets the title first.
  if (layout.meta) drawText(ctx.page, layout.meta, x + width - layout.metaWidth, top, preset.metaSize, fonts.italic, MUTED);
  ctx.y = drawLines(ctx.page, layout.below, x, ctx.y + 1.5, width, fonts.italic, preset.metaSize, preset.metaSize + 0.5, INK) - 1.5;
}

function drawEducation(ctx: DrawContext, profile: ResumePdfProfile, fonts: Fonts, preset: DensityPreset, accent: RGB, x = ctx.left, width = ctx.width) {
  const [school, major, meta] = [profile.school, profile.major, profile.studyPeriod].map(normalizeInline);
  if (!school && !major) return;
  const item: CandidateItem = { type: 'experience', index: -1, title: school || major, subtitle: school ? major : '', meta, body: '', weight: 0 };
  ctx.section('Education', x, width, true, layoutTitle(item, fonts, preset, width).height);
  drawTitleLine(ctx, fonts, preset, item, x, width, accent);
  ctx.y -= ctx.gap(preset.itemGap);
}

function drawLanguages(ctx: DrawContext, profile: ResumePdfProfile) {
  if (!normalizeInline(profile.languages)) return;
  ctx.section('Languages');
  ctx.paragraph(profile.languages || '', ctx.left, ctx.width);
}

/** The skills paragraph in a tinted box. A list taller than a page is printed without the box. */
function drawSkillsBand(ctx: DrawContext, preset: DensityPreset, fonts: Fonts, skills: string, accent: RGB, pad: number) {
  const size = Math.max(preset.bodySize, MIN_BODY);
  const lineHeight = preset.lineHeight - 0.2;
  const ascent = size * 0.7;
  const width = ctx.width - pad * 2;
  const height = measureParagraphHeight(skills, fonts.regular, size, width, lineHeight) - lineHeight + ascent + 12;
  const draw = () => ctx.paragraph(skills, ctx.left + pad, width, size, fonts.regular, INK, lineHeight);
  if (height > ctx.top - ctx.bottom) return draw();
  ctx.ensure(height);
  const topY = ctx.y + ascent;
  ctx.box(ctx.left, topY, ctx.width, height, tintFromAccent(accent), () => { ctx.y = topY - 5.5 - ascent; draw(); });
}

function drawItemList(ctx: DrawContext, fonts: Fonts, preset: DensityPreset, items: CandidateItem[], label: string, x: number, width: number, accent: RGB, card = false) {
  if (!items.length) return;
  const ascent = preset.titleSize * 0.7;
  const inset = card ? 3 : 0;
  const heightOf = (item: CandidateItem) => measureItemHeight(item, fonts, preset, width - inset * 2) + (card ? ascent + 5 : 0);
  /** The title and first line of an item, which stay together. */
  const openingOf = (item: CandidateItem) => layoutTitle(item, fonts, preset, width - inset * 2).height + measureBulletsHeight(item.body, fonts, preset, width - inset * 2 - 1.5, 1) + 2 + (card ? ascent + 5 : 0);
  // A short first item moves with its heading. A long one only needs to start under it, or a large part of the page would be left empty.
  const first = heightOf(items[0]);
  ctx.section(label, x, width, !card, first <= (ctx.top - ctx.bottom) / 4 ? first : openingOf(items[0]));
  for (const item of items) {
    const drawItem = () => {
      ctx.ensure(openingOf(item));
      drawTitleLine(ctx, fonts, preset, item, x + inset, width - inset * 2, accent);
      ctx.bullets(item.body, x + inset + 1.5, width - inset * 2 - 1.5, item.type === 'experience' ? preset.maxExperienceBullets : preset.maxProjectBullets);
    };
    if (card) {
      drawCard(item);
    } else {
      drawItem();
      ctx.y -= ctx.gap(preset.itemGap);
    }
  }
  /** One box for the item. A box that would leave a quarter of the page empty by moving on is split between lines instead. */
  function drawCard(item: CandidateItem) {
    const max = item.type === 'experience' ? preset.maxExperienceBullets : preset.maxProjectBullets;
    const bulletWidth = width - inset * 2 - 1.5;
    const titleHeight = layoutTitle(item, fonts, preset, width - inset * 2).height;
    let lines = splitBullets(item.body, max);
    for (let first = true; ;) {
      const heightWith = (n: number) => (first ? titleHeight : 0) + measureBulletsHeight(lines.slice(0, n).join('\n'), fonts, preset, bulletWidth, n) + ascent + 5;
      const room = ctx.y - ctx.bottom;
      let n = lines.length;
      if (heightWith(n) > room) {
        // At least two lines stay on each side of the break.
        for (n = lines.length - 2; n >= 2 && heightWith(n) > room; n -= 1);
        if (n < 2 || (heightWith(lines.length) <= ctx.top - ctx.bottom && room < (ctx.top - ctx.bottom) / 4)) {
          if (ctx.y < ctx.top - ascent - 1) { ctx.newPage(); ctx.y -= ascent; continue; }
          n = lines.length;
        }
      }
      const height = heightWith(n);
      const part = lines.slice(0, n).join('\n');
      const draw = () => {
        if (first) drawTitleLine(ctx, fonts, preset, item, x + inset, width - inset * 2, accent);
        ctx.bullets(part, x + inset + 1.5, bulletWidth, n);
      };
      // Taller than a whole page and unsplittable: printed without the box.
      if (height > ctx.top - ctx.bottom) { draw(); ctx.y -= ctx.gap(preset.itemGap); return; }
      const topY = ctx.y + ascent;
      ctx.box(x - 4, topY, width + 8, height, PALE, () => { ctx.y = topY - 5.5 - ascent; draw(); });
      lines = lines.slice(n);
      if (!lines.length) return;
      first = false;
      ctx.newPage();
      ctx.y -= ascent;
    }
  }
}

type RailSection = { title: string; parts: string[] };

/** Draws the boxed rail and returns the sections that did not fit, for the main column to print. Each part starts on its own line. */
function drawRail(ctx: DrawContext, fonts: Fonts, preset: DensityPreset, sections: RailSection[], x: number, y: number, width: number, accent: RGB, fill: RGB): RailSection[] {
  const titleSize = Math.max(8, preset.sectionSize - 2.2);
  const bodySize = Math.max(MIN_BODY, preset.bodySize);
  const lineHeight = Math.max(MIN_BODY, preset.lineHeight - 1.15);
  // From the top of the box to the heading's baseline: room for its capitals at any size.
  const drop = Math.max(6.5, titleSize * 0.72 + 1.5);
  return sections.filter(({ title, parts }) => {
    const lines = parts.flatMap((part) => wrapTextLines(normalizeInline(part), fonts.regular, bodySize, width - 2));
    if (!lines.length) return false;
    const height = drop + titleSize + 5.5 + lines.length * lineHeight;
    if (y - height < ctx.bottom) return true;
    ctx.page.drawRectangle({ x: x - 4, y: y - height + 3, width: width + 8, height, color: fill, borderColor: RULE, borderWidth: 0.22 });
    drawText(ctx.page, title.toUpperCase(), x, y - drop, titleSize, fonts.bold, accent);
    drawLines(ctx.page, lines, x, y - drop - titleSize - 3, width, fonts.regular, bodySize, lineHeight, INK);
    y -= height + 5;
    return false;
  });
}

function drawRailOverflow(ctx: DrawContext, sections: RailSection[], x: number, width: number) {
  for (const { title, parts } of sections) { ctx.section(title, x, width); ctx.paragraph(parts.join('\n\n'), x, width); }
}

function educationParts(profile: ResumePdfProfile) {
  return [[profile.school, profile.major, profile.studyPeriod].map(normalizeInline).filter(Boolean).join(', ')];
}

function drawTemplate1(args: { ctx: DrawContext; fonts: Fonts; preset: DensityPreset; profile: ResumePdfProfile; items: CandidateItem[]; narrative: PreparedNarrative; accent: RGB }) {
  drawHeaderClassic(args.ctx, args.profile, args.fonts, args.preset, args.accent);
  if (args.narrative.summary) { args.ctx.section('Summary'); args.ctx.paragraph(args.narrative.summary, args.ctx.left, args.ctx.width); }
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'experience'), 'Professional Experience', args.ctx.left, args.ctx.width, args.accent);
  drawEducation(args.ctx, args.profile, args.fonts, args.preset, args.accent);
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'project'), 'Projects', args.ctx.left, args.ctx.width, args.accent);
  if (args.narrative.skills) { args.ctx.section('Skills'); args.ctx.paragraph(args.narrative.skills, args.ctx.left, args.ctx.width, Math.max(args.preset.bodySize, MIN_BODY), args.fonts.regular, INK, args.preset.lineHeight); }
  drawLanguages(args.ctx, args.profile);
}

function drawTemplate2(args: { ctx: DrawContext; fonts: Fonts; preset: DensityPreset; profile: ResumePdfProfile; items: CandidateItem[]; narrative: PreparedNarrative; accent: RGB }) {
  drawHeaderLeft(args.ctx, args.profile, args.fonts, args.preset, args.accent);
  if (args.narrative.skills) drawSkillsBand(args.ctx, args.preset, args.fonts, args.narrative.skills, args.accent, 5);
  if (args.narrative.summary) { args.ctx.section('Profile'); args.ctx.paragraph(args.narrative.summary, args.ctx.left, args.ctx.width); }
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'experience'), 'Experience', args.ctx.left, args.ctx.width, args.accent);
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'project'), 'Projects', args.ctx.left, args.ctx.width, args.accent);
  drawEducation(args.ctx, args.profile, args.fonts, args.preset, args.accent);
  drawLanguages(args.ctx, args.profile);
}

function drawTemplate3(args: { ctx: DrawContext; fonts: Fonts; preset: DensityPreset; profile: ResumePdfProfile; items: CandidateItem[]; narrative: PreparedNarrative; accent: RGB }) {
  const railWidth = 150;
  const railX = args.ctx.left;
  const mainX = railX + railWidth + 18;
  const mainWidth = args.ctx.right - mainX;
  args.ctx.page.drawRectangle({ x: railX - 5, y: args.ctx.bottom, width: railWidth + 10, height: args.ctx.top - args.ctx.bottom, color: SOFT, borderColor: RULE, borderWidth: 0.25 });
  const name = layoutName(args.profile, args.fonts.bold, args.preset.nameSize + 1, mainWidth);
  // Low enough under the first rail heading for a text reader to see two lines, not "Ana BellCONTACT".
  args.ctx.y = drawLines(args.ctx.page, name.lines, mainX, args.ctx.y - 23, mainWidth, args.fonts.bold, name.size, name.size + 1.5, args.accent) + 4;
  drawRule(args.ctx.page, mainX, args.ctx.right, args.ctx.y, args.accent, 0.7);
  args.ctx.y -= 9;
  const overflow = drawRail(args.ctx, args.fonts, args.preset, [
    { title: 'Contact', parts: contactParts(args.profile) },
    { title: 'Education', parts: educationParts(args.profile) },
    { title: 'Skills', parts: [args.narrative.skills] },
    { title: 'Languages', parts: [args.profile.languages || ''] },
  ], railX + 3, args.ctx.top - 6, railWidth - 6, args.accent, WHITE);
  if (args.narrative.summary) { args.ctx.section('Profile', mainX, mainWidth); args.ctx.paragraph(args.narrative.summary, mainX, mainWidth); }
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'experience'), 'Experience', mainX, mainWidth, args.accent);
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'project'), 'Projects', mainX, mainWidth, args.accent);
  drawRailOverflow(args.ctx, overflow, mainX, mainWidth);
}

function drawTemplate4(args: { ctx: DrawContext; fonts: Fonts; preset: DensityPreset; profile: ResumePdfProfile; items: CandidateItem[]; narrative: PreparedNarrative; accent: RGB }) {
  const textX = args.ctx.left + 12;
  const textWidth = args.ctx.width - 24;
  const name = layoutName(args.profile, args.fonts.bold, args.preset.nameSize, textWidth);
  const contact = contactLines(args.profile, args.fonts, args.preset, textWidth);
  const contentHeight = name.height + contact.length * (args.preset.contactSize + 1.2);
  const bannerHeight = Math.max(54, contentHeight + 22);
  const bannerTop = args.ctx.y + 8;
  args.ctx.page.drawRectangle({ x: args.ctx.left, y: bannerTop - bannerHeight, width: args.ctx.width, height: bannerHeight, color: args.accent });
  const firstBaseline = bannerTop - (bannerHeight - contentHeight) / 2 - name.size * 0.75;
  const contactY = drawLines(args.ctx.page, name.lines, textX, firstBaseline, textWidth, args.fonts.bold, name.size, name.size + 1.5, WHITE);
  drawLines(args.ctx.page, contact, textX, contactY + name.size * 0.75 - args.preset.contactSize, textWidth, args.fonts.regular, args.preset.contactSize, args.preset.contactSize + 1.2, WHITE);
  args.ctx.y = bannerTop - bannerHeight - args.preset.sectionSize;
  if (args.narrative.summary) { args.ctx.section('Summary', args.ctx.left, args.ctx.width, false); args.ctx.paragraph(args.narrative.summary, args.ctx.left, args.ctx.width); }
  if (args.narrative.skills) {
    args.ctx.section('Skills', args.ctx.left, args.ctx.width, false);
    drawSkillsBand(args.ctx, args.preset, args.fonts, args.narrative.skills, args.accent, 5);
  }
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'experience'), 'Experience', args.ctx.left, args.ctx.width, args.accent, true);
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'project'), 'Projects', args.ctx.left, args.ctx.width, args.accent, true);
  drawEducation(args.ctx, args.profile, args.fonts, args.preset, args.accent);
  drawLanguages(args.ctx, args.profile);
}

function drawTemplate5(args: { ctx: DrawContext; fonts: Fonts; preset: DensityPreset; profile: ResumePdfProfile; items: CandidateItem[]; narrative: PreparedNarrative; accent: RGB }) {
  const name = layoutName(args.profile, args.fonts.bold, args.preset.nameSize + 1.5, args.ctx.width);
  args.ctx.y = drawLines(args.ctx.page, name.lines, args.ctx.left, args.ctx.y - 2, args.ctx.width, args.fonts.bold, name.size, name.size + 1.5, args.accent);
  if (args.narrative.skills) drawSkillsBand(args.ctx, args.preset, args.fonts, args.narrative.skills, args.accent, 7);
  const railWidth = 136;
  const mainWidth = args.ctx.width - railWidth - 18;
  const railX = args.ctx.left + mainWidth + 18;
  const overflow = drawRail(args.ctx, args.fonts, args.preset, [
    { title: 'Contact', parts: contactParts(args.profile) },
    { title: 'Education', parts: educationParts(args.profile) },
    { title: 'Languages', parts: [args.profile.languages || ''] },
  ], railX, args.ctx.y - HEADING_LIFT, railWidth, args.accent, PALE);
  if (args.narrative.summary) { args.ctx.section('Profile', args.ctx.left, mainWidth); args.ctx.paragraph(args.narrative.summary, args.ctx.left, mainWidth); }
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'experience'), 'Experience', args.ctx.left, mainWidth, args.accent);
  drawItemList(args.ctx, args.fonts, args.preset, args.items.filter((item) => item.type === 'project'), 'Projects', args.ctx.left, mainWidth, args.accent);
  drawRailOverflow(args.ctx, overflow, args.ctx.left, mainWidth);
}

function drawResumeLayout(args: { template: ResumeTemplateId; ctx: DrawContext; fonts: Fonts; preset: DensityPreset; profile: ResumePdfProfile; items: CandidateItem[]; narrative: PreparedNarrative; accent: RGB }) {
  if (args.template === 'style2') return drawTemplate2(args);
  if (args.template === 'style3') return drawTemplate3(args);
  if (args.template === 'style4') return drawTemplate4(args);
  if (args.template === 'style5') return drawTemplate5(args);
  return drawTemplate1(args);
}

async function renderAttempt(args: { template: ResumeTemplateId; profile: ResumePdfProfile; request: ResumeRenderRequest; items: CandidateItem[]; density: DensityPreset; enhancedSkills?: string; narrative?: PreparedNarrative; stretch?: LastPageStretch }): Promise<RenderAttempt> {
  const preset = args.density;
  const narrative = args.narrative || ownNarrative(args.profile, args.request, args.enhancedSkills);
  const textCorpus = [args.profile.name, args.profile.pageHeadline, ...contactParts(args.profile), narrative.summary, narrative.skills, args.profile.languages, args.profile.major, args.profile.school, args.profile.studyPeriod, ...args.items.flatMap((item) => [item.title, item.subtitle, item.meta, item.body])].filter(Boolean).join('\n');
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${normalizeInline(args.profile.name)} Resume`.trim());
  pdf.setCreator('CV Assistant');
  pdf.setProducer('CV Assistant');
  const fonts = await embedResumeFonts(pdf, textCorpus);
  const accent = accentColor(args.request.stylePreferences?.accentColor);
  const size = PAGES[args.request.paper ?? 'A4'];
  const ctx = createDrawContext({ size, pdf, fonts, preset, accent, stretch: args.stretch });
  drawResumeLayout({ template: args.template, ctx, fonts, preset, profile: args.profile, items: args.items, narrative, accent });
  const pageCount = pdf.getPageCount();
  const usableHeight = size[1] - preset.marginY * 2;
  const lastPageFillRatio = Math.max(0, Math.min(1, (ctx.top - ctx.y) / usableHeight));
  const bytes = await pdf.save({ useObjectStreams: true, addDefaultPage: false });
  return { bytes, pageCount, lastPageFillRatio, density: preset, items: args.items, usingTimes: fonts.usingTimes };
}

/** With coaching off, a short last page is spread out: its block gaps grow, and the words stay the same. */
async function stretchLastPage(attempt: RenderAttempt, render: (stretch: LastPageStretch) => Promise<RenderAttempt>): Promise<RenderAttempt> {
  if (attempt.lastPageFillRatio >= TARGET_MIN_LAST_PAGE_FILL) return attempt;
  let best = attempt;
  for (const step of STRETCH_STEPS) {
    const next = await render({ page: attempt.pageCount, gap: step.gap, leading: step.leading });
    if (next.pageCount !== attempt.pageCount || next.lastPageFillRatio > STRETCH_TARGET_FILL) break;
    best = next;
  }
  return best;
}

function dropWeakestItem(items: CandidateItem[]) {
  const projectIndex = [...items].map((item, index) => ({ item, index })).reverse().find(({ item }) => item.type === 'project')?.index;
  if (projectIndex !== undefined) return items.filter((_, index) => index !== projectIndex);
  // Skills and contact stay on the page. The last job or project may leave so those lines still fit at 9.5 pt.
  return items.slice(0, Math.max(0, items.length - 1));
}

async function truncateToTwoPages(bytes: Uint8Array) {
  const source = await PDFDocument.load(bytes);
  if (source.getPageCount() <= MAX_PAGES) return bytes;
  const target = await PDFDocument.create();
  const copied = await target.copyPages(source, [0, 1]);
  copied.forEach((page) => target.addPage(page));
  return target.save({ useObjectStreams: true, addDefaultPage: false });
}

/**
 * Jev, when JEV_SEND_PROFILE is on, says per item whether to lead with it, keep it, shorten it or drop it for this job. It only changes order
 * (the weight), cuts a shortened item to its first lines, and makes a "drop" item the first to go when the page is full. It never rewrites text.
 * With Jev off or unsure, items come back unchanged.
 */
async function applyJevTriage(items: CandidateItem[], profile: ResumePdfProfile, jobDescription?: string): Promise<CandidateItem[]> {
  if (!jobDescription || items.length < 2) return items;
  const keyOf = (item: CandidateItem) => `${item.type}-${item.index}`;
  const verdicts = await triageCvItems(items.map((item) => ({ key: keyOf(item), title: item.title, text: item.body })), jobDescription, { redaction: redactionContextFromProfile(profile), signal: AbortSignal.timeout(12_000) });
  if (!verdicts.size) return items;
  return items.map((item) => {
    const action = verdicts.get(keyOf(item));
    if (action === 'lead') return { ...item, weight: item.weight + 40 };
    if (action === 'drop') return { ...item, weight: item.weight - 700 };
    if (action === 'shorten') return { ...item, body: item.body.split('\n').filter((line) => line.trim()).slice(0, 2).join('\n') };
    return item;
  });
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Names what the person chose or wrote that is not on the page, in sentences the page can show. Empty when nothing was cut. */
function describeCuts(args: { chosen: CandidateItem[]; printed: CandidateItem[]; density: DensityPreset; written: string; summary: string; truncated: boolean }) {
  const keyOf = (item: CandidateItem) => `${item.type}-${item.index}`;
  const nameOf = (item: CandidateItem) => Array.from(item.title || (item.type === 'experience' ? 'Untitled job' : 'Untitled project')).slice(0, 40).join('');
  const list = (names: string[]) => (names.length > 5 ? [...names.slice(0, 5), `${names.length - 5} more`] : names).join('; ');
  const printed = new Map(args.printed.map((item) => [keyOf(item), item]));
  const dropped = args.chosen.filter((item) => !printed.has(keyOf(item))).map(nameOf);
  const chosen = new Map(args.chosen.map((item) => [keyOf(item), item]));
  const trimmed = args.printed.flatMap((item) => {
    const max = item.type === 'experience' ? args.density.maxExperienceBullets : args.density.maxProjectBullets;
    const lines = splitBulletSource((chosen.get(keyOf(item)) || item).body).length - splitBullets(item.body, max).length;
    return lines > 0 ? [`${nameOf(item)} (${count(lines, 'line')})`] : [];
  });
  const written = normalizeInline(args.written);
  return [
    dropped.length ? `${count(dropped.length, 'item')} did not fit on two pages: ${list(dropped)}.` : '',
    trimmed.length ? `Lines trimmed to fit: ${list(trimmed)}.` : '',
    args.summary && args.summary.length < written.length && written.startsWith(args.summary) ? 'Your summary was shortened.' : '',
    args.truncated ? 'Text past the second page was cut off.' : '',
  ].filter(Boolean).join(' ');
}

export async function renderResumePdf(args: { template: ResumeTemplateId; profile: ResumePdfProfile; request: ResumeRenderRequest }): Promise<ResumePdfResult> {
  const enhanced = await maybeEnhanceContent({ profile: args.profile, request: args.request });
  let items = collectItems({ profile: args.profile, request: args.request, enhancedProjects: enhanced.enhancedProjects, enhancedExperiences: enhanced.enhancedExperiences });
  const chosen = items;
  items = await applyJevTriage(items, args.profile, args.request.jobDescription);
  items.sort((a, b) => b.weight - a.weight);
  const backfill = args.request.autoFit ? collectBackfillItems(args.profile, items) : [];
  const narrative = await maybePrepareNarrative({ profile: args.profile, request: args.request, enhancedSkills: enhanced.enhancedSkills, items });
  let best: RenderAttempt | null = null;
  // Every round drops at least one item, so this ends. A fixed round limit used to leave the rest to be cut off the page, unnamed.
  while (true) {
    let pages = 0;
    for (const density of SETTINGS) {
      let attempt = await renderAttempt({ template: args.template, profile: args.profile, request: args.request, items, density, enhancedSkills: enhanced.enhancedSkills, narrative });
      best = !best || attempt.pageCount < best.pageCount || attempt.bytes.length < best.bytes.length ? attempt : best;
      pages = attempt.pageCount;
      if (attempt.pageCount <= MAX_PAGES) {
        // More of the person's work fills a short last page, at this same setting.
        while (args.request.autoFit && attempt.lastPageFillRatio < TARGET_MIN_LAST_PAGE_FILL && backfill.length > 0) {
          const expanded = [...items, backfill.shift()!].sort((a, b) => b.weight - a.weight);
          const larger = await renderAttempt({ template: args.template, profile: args.profile, request: args.request, items: expanded, density, enhancedSkills: enhanced.enhancedSkills, narrative });
          if (larger.pageCount <= MAX_PAGES) { items = expanded; attempt = larger; }
        }
        // The largest text that adds no page, or that still fits on two when the person asked for large text.
        const size = args.request.stylePreferences?.textSize || 'auto';
        if (density.key === DENSITIES[0].key && size !== 'small') {
          for (const factor of LARGER) {
            const larger = await renderAttempt({ template: args.template, profile: args.profile, request: args.request, items, density: enlarged(density, factor), enhancedSkills: enhanced.enhancedSkills, narrative });
            if (larger.pageCount <= (size === 'large' ? MAX_PAGES : attempt.pageCount) && (larger.pageCount === 1 || larger.lastPageFillRatio >= NEARLY_EMPTY_PAGE)) { attempt = larger; break; }
          }
        }
        // One stray line on a second page: use the next tighter setting when it saves the page.
        if (attempt.pageCount > 1 && attempt.lastPageFillRatio < NEARLY_EMPTY_PAGE) {
          // Only settings with the same line limit: a page is not saved by cutting lines that fit.
          for (const tighter of SETTINGS.slice(SETTINGS.indexOf(density) + 1).filter((next) => next.maxExperienceBullets === density.maxExperienceBullets)) {
            const shorter = await renderAttempt({ template: args.template, profile: args.profile, request: args.request, items, density: tighter, enhancedSkills: enhanced.enhancedSkills, narrative });
            if (shorter.pageCount < attempt.pageCount) { attempt = shorter; break; }
          }
        }
        if (!args.request.autoFit) {
          const chosen = attempt;
          attempt = await stretchLastPage(chosen, (stretch) => renderAttempt({ template: args.template, profile: args.profile, request: args.request, items: chosen.items, density: chosen.density, enhancedSkills: enhanced.enhancedSkills, narrative, stretch }));
        }
        const atsText = [args.profile.name, args.profile.major, args.profile.school, narrative.summary, narrative.skills, ...items.flatMap((item) => [item.title, item.subtitle, item.body])].join(' ');
        return { bytes: attempt.bytes, telemetry: { pageCount: attempt.pageCount, density: attempt.density.key, atsScore: scoreAts(atsText, args.request.jobDescription, attempt.pageCount), selectedExperiences: items.filter((item) => item.type === 'experience').length, selectedProjects: items.filter((item) => item.type === 'project').length, finalItemCount: items.length, lastPageFillRatio: attempt.lastPageFillRatio, usingTimes: attempt.usingTimes, truncatedToTwoPages: false, leftOut: describeCuts({ chosen, printed: items, density: attempt.density, written: args.profile.profileSummary || '', summary: narrative.summary, truncated: false }) } };
      }
    }
    if (!items.length) break;
    // Far too long: drop most of the excess at once, keeping about a page spare, then go one at a time.
    for (let drop = Math.max(1, Math.floor((items.length * (pages - MAX_PAGES - 1)) / pages)); drop > 0; drop -= 1) items = dropWeakestItem(items);
  }
  const fallback = best || await renderAttempt({ template: args.template, profile: args.profile, request: args.request, items, density: DENSITIES[DENSITIES.length - 1], enhancedSkills: enhanced.enhancedSkills, narrative });
  const finalBytes = fallback.pageCount > MAX_PAGES ? await truncateToTwoPages(fallback.bytes) : fallback.bytes;
  const finalPageCount = fallback.pageCount > MAX_PAGES ? MAX_PAGES : fallback.pageCount;
  const atsText = [args.profile.name, args.profile.major, args.profile.school, narrative.summary, narrative.skills, ...items.flatMap((item) => [item.title, item.subtitle, item.body])].join(' ');
  return { bytes: finalBytes, telemetry: { pageCount: finalPageCount, density: fallback.density.key, atsScore: scoreAts(atsText, args.request.jobDescription, finalPageCount), selectedExperiences: items.filter((item) => item.type === 'experience').length, selectedProjects: items.filter((item) => item.type === 'project').length, finalItemCount: items.length, lastPageFillRatio: fallback.lastPageFillRatio, usingTimes: fallback.usingTimes, truncatedToTwoPages: fallback.pageCount > MAX_PAGES, leftOut: describeCuts({ chosen, printed: fallback.items, density: fallback.density, written: args.profile.profileSummary || '', summary: narrative.summary, truncated: fallback.pageCount > MAX_PAGES }) } };
}
