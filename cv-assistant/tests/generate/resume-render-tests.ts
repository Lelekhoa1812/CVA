import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PDFPage } from 'pdf-lib';
import { wrapTextLines } from '../../src/app/api/resume/pdf-layout';
import { readPdf } from '../../src/lib/documents/pdf-read';
import { renderResumePdf, type ResumePdfProfile, type ResumeRenderRequest, type ResumeTemplateId } from '../../src/lib/resume/pdf-renderer';
import { splitSentences } from '../../src/lib/text/sentences';
import { runSuite } from '../security/harness';
import { nurse, people } from './resume-people';

const styles: ResumeTemplateId[] = ['style1', 'style2', 'style3', 'style4', 'style5'];
const HEADINGS = new Set(['Summary', 'Profile', 'Professional Experience', 'Experience', 'Projects', 'Education', 'Skills', 'Languages', 'CONTACT', 'EDUCATION', 'SKILLS', 'LANGUAGES']);
const plain = (value: string) => value.normalize('NFC').replace(/\s+/g, '');

type Box = { page: PDFPage; x: number; y: number; width: number; height: number };
type Text = Box & { text: string };
const boxes: Box[] = [];
const texts: Text[] = [];
const { drawRectangle, drawText } = PDFPage.prototype;
PDFPage.prototype.drawRectangle = function (options) { boxes.push({ page: this, x: options!.x!, y: options!.y!, width: options!.width!, height: options!.height! }); return drawRectangle.call(this, options); };
PDFPage.prototype.drawText = function (text, options) { const size = options!.size!; texts.push({ page: this, text, x: options!.x!, y: options!.y!, width: options!.font!.widthOfTextAtSize(text, size), height: size * 0.68 }); return drawText.call(this, text, options); };

async function render(template: ResumeTemplateId, profile: ResumePdfProfile, request: Partial<ResumeRenderRequest> = {}) {
  const all = (items?: unknown[]) => (items || []).map((_, index) => index);
  const result = await renderResumePdf({ template, profile, request: { selectedExperiences: all(profile.experiences), selectedProjects: all(profile.projects), ...request } });
  const pages = (await readPdf(result.bytes)).pages;
  return { ...result, text: pages.map((page) => page.text).join('\n') };
}

/** The person's own words that a style must print. */
function written(profile: ResumePdfProfile) {
  return [profile.name, profile.email, profile.phone, profile.website, profile.linkedin, profile.school, profile.major, profile.studyPeriod, profile.profileSummary, profile.languages, ...(profile.skills || '').split(', '),
    ...[...(profile.experiences || []), ...(profile.projects || [])].flatMap((item) => Object.values(item).flatMap((value) => value.split('\n').flatMap((line) => splitSentences(line.replace(/^- /, '')))))].filter((value): value is string => Boolean(value));
}

/** What is left of the page after the person's words and the section headings are taken away. */
function unexplained(text: string, profile: ResumePdfProfile) {
  let rest = plain(text);
  for (const part of [...written(profile), ...HEADINGS].map(plain).sort((a, b) => b.length - a.length)) rest = rest.split(part).join('|');
  return rest.replace(/[|•·,-]/g, '');
}

runSuite('resume render', [
  { name: 'sentences stay whole at abbreviations, initials, versions and decimals', run: () => {
    const cases = [
      ["Nursed at St. Vincent's Hospital.", 'Reported to Dr. Helen Moss on trials.'],
      ['Worked for Acme Pty. Ltd. on site.', 'Used tools, e.g. Excel, daily.', 'Ran tests, i.e. Playwright.'],
      ['Reported to J. R. Moss.', 'Wrote with A.B. Singh.', 'Moved to Node 20.11.1 and cut waste by 3.5 kg.', 'Won!', 'Why?', 'Yes.'],
      ['Sat on panel No. 5 in Jan. 2020.', 'Made plan B.', 'Then shipped v2.0.', 'She said "Go."', 'We went.'],
      ['Kept rosters, logs, etc. for the ward.', 'Led a team at Acme Inc.', 'Built rosters.', 'Was a sales rep.', 'Sold 40 beds.'],
    ];
    for (const expected of cases) assert.deepEqual(splitSentences(expected.join(' ')), expected);
    assert.deepEqual(splitSentences('  \n '), []);
    for (const text of ['A. B. C.  d. ?! 1. Go\nSt. ', '... wait. Mr. X. Y.', 'No stop at all']) assert.equal(plain(splitSentences(text).join(' ')), plain(text));
  } },
  ...Object.entries(people).map(([name, profile]) => ({ name: `${name}: all five styles print every kept word, add none, stay on the page and keep boxes clear`, run: async () => {
    for (const style of styles) {
      boxes.length = texts.length = 0;
      const { text, telemetry } = await render(style, profile);
      const kept = [profile.name, profile.email, profile.phone, profile.website, profile.linkedin, profile.school, profile.major, profile.studyPeriod, profile.profileSummary, profile.languages, ...(profile.skills || '').split(', ')].filter((value): value is string => Boolean(value));
      for (const part of kept) assert.ok(plain(text).includes(plain(part)), `${style} lost: ${part}`);
      const jobs = profile.experiences || [];
      const projects = profile.projects || [];
      const printedJobs = jobs.filter((item) => plain(text).includes(plain(item.role || item.companyName || '')));
      const printedProjects = projects.filter((item) => item.name ? plain(text).includes(plain(item.name)) : (item.description || item.summary || '').split('\n').some((line) => line && plain(text).includes(plain(line.replace(/^- /, '')))));
      assert.equal(printedJobs.length, telemetry.selectedExperiences, `${style} printed ${printedJobs.length} jobs, telemetry ${telemetry.selectedExperiences}`);
      assert.equal(printedProjects.length, telemetry.selectedProjects, `${style} printed ${printedProjects.length} projects, telemetry ${telemetry.selectedProjects}`);
      if (printedJobs.length < jobs.length || printedProjects.length < projects.length) assert.ok(telemetry.selectedExperiences + telemetry.selectedProjects < jobs.length + projects.length, `${style} dropped an item without reporting it`);
      for (const item of [...printedJobs, ...printedProjects]) {
        for (const value of Object.values(item)) for (const line of value.split('\n')) for (const sentence of splitSentences(line.replace(/^- /, ''))) {
          if (sentence) assert.ok(plain(text).includes(plain(sentence)), `${style} lost: ${sentence}`);
        }
      }
      assert.equal(unexplained(text, profile), '', `${style} printed words the person did not write`);
      for (const item of texts) assert.ok(item.height / 0.68 + 0.05 >= 7.5, `${style} printed ${item.text} at ${item.height / 0.68} pt`);
      for (const item of texts) {
        const size = item.height / 0.68;
        const drawnContact = plain(item.text);
        const contact = [profile.email, profile.phone, profile.website, profile.linkedin].some((part) => {
          if (!part || drawnContact.length < 6) return false;
          const field = plain(part);
          return drawnContact.includes(field) || field.includes(drawnContact);
        });
        if (!contact) assert.ok(size + 0.05 >= 8, `${style} printed ${item.text} at ${size} pt`);
      }
      const body = [profile.profileSummary, profile.languages, ...(profile.skills || '').split(', '), ...[...(profile.experiences || []), ...(profile.projects || [])].flatMap((item) => (item.description || item.summary || '').split('\n'))].filter((value): value is string => Boolean(value)).map(plain);
      for (const item of texts) {
        const drawn = plain(item.text);
        if (drawn && body.some((part) => part === drawn || part.includes(drawn) || (part.length >= 8 && drawn.includes(part)))) assert.ok(item.height / 0.68 + 0.05 >= 9.5, `${style} printed body ${item.text} at ${item.height / 0.68} pt`);
      }
      for (const item of texts) assert.ok(item.x >= 20 && item.x + item.width <= 576 && item.y >= 18, `${style} runs off: ${item.text}`);
      for (const item of texts) for (const box of boxes) {
        if (box.page !== item.page || item.x >= box.x + box.width || item.x + item.width <= box.x || item.y >= box.y + box.height || item.y + item.height <= box.y) continue;
        assert.ok(item.y >= box.y + 1 && item.y + item.height <= box.y + box.height - 1 && item.x >= box.x && item.x + item.width <= box.x + box.width, `${style} crosses a box edge: ${item.text}`);
      }
      for (const [i, a] of texts.entries()) for (const b of texts.slice(i + 1)) {
        assert.ok(a.page !== b.page || a.x + a.width <= b.x + 0.1 || b.x + b.width <= a.x + 0.1 || a.y + a.height <= b.y || b.y + b.height <= a.y, `${style} overlaps: ${a.text} / ${b.text}`);
      }
      const starts = [profile.name!, profile.experiences![0].role || profile.experiences![0].companyName!].map((part) => plain(text).indexOf(plain(part)));
      assert.ok(starts[0] === 0 && starts[1] > 0, `${style} reading order`);
    }
  } })),
  { name: 'a long summary is cut between sentences, and a dash inside a sentence is kept', run: async () => {
    const first = `Cares for ${'older '.repeat(40)}people.`;
    const { text } = await render('style1', { ...nurse, profileSummary: `${first} ${'Second '.repeat(30)}part.`, experiences: [{ ...nurse.experiences![0], description: 'Moved to the night team - Ward 5 only.' }] });
    assert.ok(plain(text).includes(plain(first)) && !text.includes('Second'));
    assert.match(text, /Moved to the night team - Ward 5 only\./);
  } },
  { name: 'text is as large as fits without an extra page, unless the person asks for small', run: async () => {
    const largest = () => Math.max(...texts.filter((item) => item.text.includes('older')).map((item) => item.height / 0.68));
    const short = { ...nurse, profileSummary: 'Cares for older people.', experiences: nurse.experiences!.slice(0, 1), projects: [] };
    texts.length = 0;
    const roomy = await render('style1', short, { stylePreferences: { textSize: 'auto' } });
    // Every size is tried, so the page that was kept is measured by its own report.
    assert.ok(roomy.telemetry.pageCount === 1 && largest() >= 9.9, `body text is ${largest()}`);
    texts.length = 0;
    await render('style1', short, { stylePreferences: { textSize: 'small' } });
    assert.ok(largest() >= 9.5, `small body text is ${largest()}`);
    for (const item of texts) assert.ok(item.height / 0.68 + 0.05 >= 7.5, `small printed ${item.text} at ${item.height / 0.68} pt`);
  } },
  { name: 'rail sections that do not fit move to the main column', run: async () => {
    const skills = Array.from({ length: 38 }, (_, i) => `Skill number ${i + 1} ${'with a long description '.repeat(8)}`.trim()).join(', ');
    const { text } = await render('style3', { ...nurse, skills });
    assert.ok(text.includes('Skill number 38') && text.includes('English, Yoruba'));
  } },
  { name: 'every skill prints past 38, and nothing is reported when nothing is cut', run: async () => {
    const skills = Array.from({ length: 60 }, (_, i) => `Skill ${i + 1}x`).join(', ');
    for (const style of styles) {
      const { text, telemetry } = await render(style, { ...nurse, skills });
      for (const skill of skills.split(', ')) assert.ok(plain(text).includes(plain(skill)), `${style} lost: ${skill}`);
      assert.equal(telemetry.leftOut, '', `${style}: ${telemetry.leftOut}`);
    }
  } },
  { name: 'dropped jobs, trimmed lines and a shortened summary are all named', run: async () => {
    const line = `Kept ${'careful '.repeat(60)}records.`;
    const experiences = Array.from({ length: 12 }, (_, i) => ({ companyName: `Ward ${i + 1}`, role: `Post ${i + 1}`, description: Array.from({ length: 6 }, () => line).join('\n') }));
    const { telemetry } = await render('style1', { ...nurse, profileSummary: `Cares for ${'older '.repeat(60)}people. ${'Second '.repeat(10)}part.`, experiences, projects: [] });
    assert.ok(telemetry.selectedExperiences < 12);
    assert.match(telemetry.leftOut, /did not fit on two pages: .*Post 12/);
    assert.match(telemetry.leftOut, /Post 1 \(\d lines\)/);
    assert.match(telemetry.leftOut, /summary was shortened/);
  } },
  { name: 'every bullet line prints when it fits on two pages, even past the usual limits', run: async () => {
    const lines = (what: string, n: number) => Array.from({ length: n }, (_, i) => `${what} line ${i + 1} of the ward record.`);
    const profile = { ...nurse, experiences: [{ ...nurse.experiences![0], description: lines('Job', 9).join('\n') }], projects: [{ name: 'Audit', description: lines('Project', 6).join('\n') }] };
    for (const style of styles) {
      const { text, telemetry } = await render(style, profile);
      for (const line of [...lines('Job', 9), ...lines('Project', 6)]) assert.ok(plain(text).includes(plain(line)), `${style} lost: ${line}`);
      assert.equal(telemetry.leftOut, '', `${style}: ${telemetry.leftOut}`);
    }
    // Too much for two pages at full length: lines are trimmed before any job is dropped.
    const many = Array.from({ length: 6 }, (_, i) => ({ companyName: `Ward ${i + 1}`, role: `Post ${i + 1}`, description: lines(`Post ${i + 1} ${'careful '.repeat(24)}`, 14).join('\n') }));
    const { telemetry } = await render('style1', { ...nurse, experiences: many, projects: [] });
    assert.ok(telemetry.pageCount <= 2 && telemetry.selectedExperiences === 6, telemetry.leftOut);
    assert.match(telemetry.leftOut, /Lines trimmed to fit: Post 1 \(\d+ lines\)/);
  } },
  { name: 'a long boxed job continues on the next page instead of leaving a hole', run: async () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `Improved ward process number ${i + 1} with the night team.`).join('\n');
    const job = nurse.experiences![0];
    boxes.length = texts.length = 0;
    const { text, telemetry } = await render('style4', { ...nurse, experiences: [{ ...job, description: lines(22) }, { ...job, role: 'Second post', description: lines(20) }], projects: [] });
    const firstPage = texts.filter((item) => item.page === texts[0].page);
    assert.equal(telemetry.pageCount, 2);
    assert.ok(firstPage.some((item) => item.text === 'Second post'), 'the second job starts on page one');
    assert.equal(text.match(/process number 20 with/g)?.length, 2);
    for (const item of texts) for (const box of boxes) {
      if (box.page !== item.page || item.y >= box.y + box.height || item.y + item.height <= box.y || item.x >= box.x + box.width || item.x + item.width <= box.x) continue;
      assert.ok(item.y >= box.y + 1 && item.y + item.height <= box.y + box.height - 1, `crosses a box edge: ${item.text}`);
    }
  } },
  { name: 'a long first item under a heading starts on the page it follows, and no title is left alone', run: async () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `Improved ward process number ${i + 1} with the night team.`).join('\n');
    for (const style of styles) {
      for (let before = 24; before <= 56; before += 2) {
        texts.length = 0;
        const { telemetry } = await render(style, { ...nurse, experiences: [{ ...nurse.experiences![0], description: lines(before) }], projects: [{ name: 'Audit', description: lines(30) }] });
        if (telemetry.pageCount !== 2) continue;
        // The kept attempt was drawn last, or is the last one whose pages hold both items.
        const start = texts.map((item) => item.text).lastIndexOf('Audit');
        const page = texts[start].page;
        const after = texts.slice(start + 1).filter((item) => item.page === page && item.text.startsWith('Improved')).length;
        assert.ok(after >= 1, `${style} ${before}: the project title is alone at the foot of its page`);
        const firstPage = texts.filter((item) => item.text === 'Enrolled Nurse').at(-1)!.page;
        const lowest = Math.min(...texts.filter((item) => item.page === firstPage).map((item) => item.y));
        // A box may move whole when that leaves no more than about a quarter of the page.
        assert.ok(lowest < 842 * 0.28, `${style} ${before}: page one ends at ${Math.round(lowest)}pt`);
      }
    }
  } },
  { name: 'a long link breaks after a separator and gains no spaces', run: async () => {
    const font = { widthOfTextAtSize: (value: string) => value.length };
    const link = 'https://example.org/portfolio/clinical-audit/falls-prevention?year=2025&ward=five';
    const lines = wrapTextLines(`See ${link} today`, font, 10, 30);
    assert.equal(lines.join('').replace(/^See|today$/g, '').trim(), link);
    assert.ok(lines.every((item) => item.length <= 30), lines.join('|'));
    // Every line between 'See' and the link's last piece is a piece that wrapped.
    for (const item of lines.slice(1, -2)) assert.match(item, /[/.\-?&=_]$/, lines.join('|'));
  } },
  { name: 'a model cannot add a summary, a figure or a skill the person never wrote', run: async () => {
    process.env.NVIDIA_NIM_API_KEY_1 = 'render-test';
    process.env.NVIDIA_NIM_EASY_MODELS = 'render-test-model';
    const originalFetch = globalThis.fetch;
    const answer = (summary: string) => { globalThis.fetch = (async () => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ summary, skills: 'Kubernetes, Wound care' }) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })) as typeof fetch; };
    try {
      const request = { autoFit: true, jobDescription: 'Nurse wanted with Kubernetes.' };
      answer('Nurse who trains staff.');
      const rewritten = await render('style1', nurse, request);
      assert.ok(rewritten.text.includes('Nurse who trains staff.') && rewritten.text.includes('Wound care') && !rewritten.text.includes('Kubernetes'));
      for (const skill of nurse.skills!.split(', ')) assert.ok(plain(rewritten.text).includes(plain(skill)), `a shorter model list lost ${skill}`);
      assert.ok(!(await render('style1', { ...nurse, profileSummary: '' }, request)).text.includes('Nurse who trains staff.'));
      answer('Nurse who cut falls by 45%.');
      assert.ok(!(await render('style1', nurse, request)).text.includes('45%'));
    } finally { globalThis.fetch = originalFetch; }
  } },
  { name: "with coaching off, a short last page is spread out with no new words, and every style keeps its page count", run: async () => {
    const short = { name: "Ana Bell", email: "ana@example.com", phone: "0400 000 000", school: "University of Technology Sydney", major: "Bachelor of Software Engineering", studyPeriod: "2014 - 2018", profileSummary: "Backend engineer who builds reliable payment services.", skills: "TypeScript, Node.js, PostgreSQL", languages: "English",
      experiences: [{ companyName: "Harbourline Payments", role: "Senior Software Engineer", location: "Sydney", timeFrom: "Mar 2022", timeTo: "Present", description: "- Rebuilt the settlement service, cutting the nightly run from 95 to 12 minutes.\n- Added contract tests across nine services." }],
      projects: [{ name: "Tidewatch", description: "- A tide alert service used by a surf club." }] } as ResumePdfProfile;
    // Measured before the stretch (0.29 to 0.53); the rail styles keep most of their space in a sidebar.
    const floor: Record<ResumeTemplateId, number> = { style1: 0.55, style2: 0.5, style3: 0.33, style4: 0.6, style5: 0.33 };
    for (const template of styles) {
      const result = await render(template, short, { autoFit: false, selectedExperiences: [0], selectedProjects: [0] });
      assert.equal(result.telemetry.pageCount, 1, `${template} grew a page`);
      assert.ok(result.telemetry.lastPageFillRatio >= floor[template], `${template} last page is ${result.telemetry.lastPageFillRatio.toFixed(2)} full`);
      assert.equal(unexplained(result.text, short), "", `${template} printed words that are not the person's`);
    }
  } },
  { name: "on two pages only the short second page is spread out: page one and the words stay the same", run: async () => {
    const long = { name: "Ana Bell", email: "ana@example.com", phone: "0400 000 000", profileSummary: "Backend engineer.", skills: "TypeScript",
      experiences: Array.from({ length: 11 }, (_, job) => ({ companyName: `Company ${job}`, role: "Engineer", timeFrom: "2020", timeTo: "2021", description: Array.from({ length: 4 }, (_, line) => `- Delivered service ${job}-${line} for the payments team, cutting the nightly reconciliation run and adding contract tests across the estate.`).join("\n") })) } as ResumePdfProfile;
    const printed = async (autoFit: boolean) => {
      const result = await renderResumePdf({ template: "style1", profile: long, request: { selectedExperiences: long.experiences!.map((_, index) => index), selectedProjects: [], autoFit } });
      return { fill: result.telemetry.lastPageFillRatio, pages: (await readPdf(result.bytes)).pages.map((page) => page.text) };
    };
    const [plainly, spread] = [await printed(true), await printed(false)];
    assert.equal(spread.pages.length, 2);
    assert.equal(spread.pages[0], plainly.pages[0]);
    assert.equal(plain(spread.pages[1]), plain(plainly.pages[1]));
    assert.ok(spread.fill > plainly.fill + 0.1, `${plainly.fill.toFixed(2)} became ${spread.fill.toFixed(2)}`);
  } },
  { name: "a resume far too long for two pages drops whole items by name and keeps the skills", run: async () => {
    const long = { name: "Ana Bell", email: "ana@example.com", skills: "Baking, Sales", profileSummary: "Backend engineer.",
      experiences: Array.from({ length: 70 }, (_, job) => ({ companyName: `Company ${job}`, role: `Role ${job}`, timeFrom: "2020", timeTo: "2021", description: Array.from({ length: 8 }, (_, line) => `- Delivered service ${job}-${line} for the payments team, cutting the nightly reconciliation run and adding contract tests across the estate, then trained the night staff.`).join("\n") })),
      projects: Array.from({ length: 20 }, (_, i) => ({ name: `Project ${i}`, description: "- Built a tide alert service used by a surf club and kept it running through two storm seasons." })) } as ResumePdfProfile;
    // Hundreds of trial pages: the draw recorder above would hold every word of each one until the process ran out of memory.
    const recording = [PDFPage.prototype.drawRectangle, PDFPage.prototype.drawText] as const;
    Object.assign(PDFPage.prototype, { drawRectangle, drawText });
    const result = await render("style1", long).finally(() => Object.assign(PDFPage.prototype, { drawRectangle: recording[0], drawText: recording[1] }));
    assert.equal(result.telemetry.pageCount, 2);
    assert.equal(result.telemetry.truncatedToTwoPages, false, result.telemetry.leftOut.slice(-120));
    assert.match(result.text, /Baking/);
    assert.match(result.telemetry.leftOut, /did not fit on two pages/);
  } },
  { name: 'a job with a start date and no end date prints Present; an end date alone and no dates stay as they are', run: async () => {
    const profile: ResumePdfProfile = { ...nurse, experiences: [
      { companyName: 'Mercy Health', role: 'Registered Nurse', location: 'Perth', timeFrom: 'Jan 2022', timeTo: '', description: '- Ran the afternoon shift.' },
      { companyName: 'Harbour Clinic', role: 'Clinic Nurse', location: 'Sydney', timeFrom: '', timeTo: 'Dec 2019', description: '- Saw patients.' },
      { companyName: 'Quay Ward', role: 'Ward Nurse', location: 'Hobart', timeFrom: '', timeTo: '', description: '- Trained staff.' },
    ] };
    const { text } = await render('style1', profile);
    assert.ok(plain(text).includes(plain('Jan 2022 - Present')), text);
    assert.ok(plain(text).includes(plain('Dec 2019')) && !plain(text).includes(plain('Dec 2019 - Present')), text);
    assert.equal(plain(text).split(plain('Present')).length - 1, 1, text);
  } },
  { name: 'the Resume Lab button says that it opens the style choice', run: () => {
    const page = readFileSync(path.join(__dirname, '../../src/app/resume/page.tsx'), 'utf8');
    assert.ok(page.includes('"Choose a style and generate"'), 'the button label does not say a style is chosen first');
    assert.ok(!page.includes('"Generate PDF"'), 'the old label is still on the button');
  } },
]);
