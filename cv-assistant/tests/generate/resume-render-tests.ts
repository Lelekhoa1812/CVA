import assert from 'node:assert/strict';
import { PDFPage } from 'pdf-lib';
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
  ...Object.entries(people).map(([name, profile]) => ({ name: `${name}: all five styles print every word, add none, stay on the page and keep boxes clear`, run: async () => {
    for (const style of styles) {
      boxes.length = texts.length = 0;
      const { text } = await render(style, profile);
      for (const part of written(profile)) assert.ok(plain(text).includes(plain(part)), `${style} lost: ${part}`);
      assert.equal(unexplained(text, profile), '', `${style} printed words the person did not write`);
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
    assert.ok(largest() < 7.5);
  } },
  { name: 'rail sections that do not fit move to the main column', run: async () => {
    const skills = Array.from({ length: 38 }, (_, i) => `Skill number ${i + 1} ${'with a long description '.repeat(8)}`.trim()).join(', ');
    const { text } = await render('style3', { ...nurse, skills });
    assert.ok(text.includes('Skill number 38') && text.includes('English, Yoruba'));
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
      assert.ok(!(await render('style1', { ...nurse, profileSummary: '' }, request)).text.includes('Nurse who trains staff.'));
      answer('Nurse who cut falls by 45%.');
      assert.ok(!(await render('style1', nurse, request)).text.includes('45%'));
    } finally { globalThis.fetch = originalFetch; }
  } },
]);
