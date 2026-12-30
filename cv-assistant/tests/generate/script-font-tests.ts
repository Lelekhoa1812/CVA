import assert from 'node:assert/strict';
import { getCoverLetterContactDetails } from '../../src/lib/cover-letter';
import { renderWithCompressionFallback } from '../../src/lib/resume/cover-letter-pdf';
import { renderResumePdf, type ResumePdfProfile } from '../../src/lib/resume/pdf-renderer';
import { findUnsupportedScripts, PdfTextError } from '../../src/lib/resume/pdf-text';
import { ALL_PACKAGES, faceFor, packagesFor, PDF_LIB_PACKAGES } from '../../src/lib/resume/script-fonts';
import { readPdf } from '../../src/lib/documents/pdf-read';
import { runSuite } from '../security/harness';
import { nurse } from './resume-people';

// Text the PDF must read back exactly, one sample per script, plus mixed lines and names. Whitespace is ignored when comparing.
const SAMPLES = {
  chinese: '张伟 是一名护士，在北京工作。',
  japanese: '山田 太郎 は東京で働いています。ひらがなとカタカナ、漢字。',
  korean: '김민수는 서울에서 간호사로 일합니다.',
  emoji: 'Ready 🚀 ✅ done ❤ 🎉',
  // The Resume Lab path turns dashes into hyphens and curly quotes into straight ones, as it always has, so the samples avoid them.
  mixed: 'Built APIs (Node.js) 在 Acme 工作 · 2019年 → 2021 • ✔',
};
const plain = (value: string) => value.normalize('NFC').replace(/\s+/g, '');

/** Every sample must read back from the finished PDF, character for character. */
async function readBack(bytes: Uint8Array, strings: string[]) {
  const text = plain((await readPdf(bytes)).pages.map((page) => page.text).join('\n'));
  for (const value of strings) assert.ok(text.includes(plain(value)), `PDF does not read back: ${value}`);
}

const cjkProfile: ResumePdfProfile = {
  ...nurse,
  name: '山田 太郎 Taro Yamada',
  profileSummary: `${SAMPLES.japanese} ${SAMPLES.emoji}`,
  skills: '护理, 김민수, 🚀 Deployments',
  languages: '中文, 日本語, 한국어',
  experiences: [
    { role: '看護師 Nurse', companyName: '北京 Hospital', location: '北京', timeFrom: '2017', timeTo: 'Present', description: `- ${SAMPLES.chinese}\n- ${SAMPLES.mixed}` },
    { role: '介護スタッフ', companyName: '서울 Care', location: 'Seoul', timeFrom: '2013', timeTo: '2017', description: `- ${SAMPLES.korean}` },
  ],
  projects: [{ name: 'Falls 🚀 Roster', description: `- ${SAMPLES.mixed}` }],
};

// Each bullet is read back on its own line, so the list markers are left out of what is compared.
const lines = (value: string | undefined) => (value || '').split('\n').map((line) => line.replace(/^- /, '')).filter(Boolean);
const CJK_STRINGS = [cjkProfile.name, ...lines(cjkProfile.profileSummary), ...lines(cjkProfile.skills), ...lines(cjkProfile.languages), ...cjkProfile.experiences!.flatMap((item) => [item.role, item.companyName, ...lines(item.description)]), cjkProfile.projects![0].name, ...lines(cjkProfile.projects![0].description)].filter((value): value is string => Boolean(value));

runSuite('script fonts', [
  { name: 'Han characters are Japanese when the text has kana and Chinese otherwise', run: () => {
    const japanese = faceFor('東', 400, packagesFor('東京です', PDF_LIB_PACKAGES));
    const chinese = faceFor('東', 400, packagesFor('东京', PDF_LIB_PACKAGES));
    assert.ok(japanese && japanese.pkg === 'jp', `expected Japanese, got ${japanese?.file}`);
    assert.ok(chinese && chinese.pkg === 'sc', `expected Chinese, got ${chinese?.file}`);
  } },
  { name: 'each sample character has a subset at both weights and the PDF path draws every script except Arabic and Hebrew', run: () => {
    for (const value of Object.values(SAMPLES)) {
      for (const char of new Set(value)) {
        if (/\s/.test(char) || /[a-zA-Z0-9.,()\-—→•✔"'&]/.test(char)) continue;
        const regular = faceFor(char, 400, packagesFor(value, PDF_LIB_PACKAGES));
        const bold = faceFor(char, 700, packagesFor(value, PDF_LIB_PACKAGES));
        assert.ok(regular || ['✔', '→', '—', '•'].includes(char) || /[\u2000-\u206F\u2190-\u21FF\u2700-\u27BF]/.test(char), `no subset for ${char}`);
        if (regular) assert.ok(bold, `no bold subset for ${char}`);
      }
    }
    assert.equal(faceFor('م', 400, PDF_LIB_PACKAGES), null);
    assert.equal(faceFor('م', 400, ALL_PACKAGES)?.pkg, 'arabic');
    assert.equal(faceFor('ש', 400, ALL_PACKAGES)?.pkg, 'hebrew');
  } },
  { name: 'Arabic, Hebrew and Thai are refused on the pdf-lib paths with their names', run: () => {
    assert.deepEqual(findUnsupportedScripts('مرحبا', new Set()), ['Arabic text (right-to-left)']);
    assert.deepEqual(findUnsupportedScripts('שלום', new Set()), ['Hebrew text (right-to-left)']);
    assert.deepEqual(findUnsupportedScripts('สวัสดี', new Set()), ['Thai text']);
    assert.deepEqual(findUnsupportedScripts(SAMPLES.mixed + SAMPLES.japanese, new Set()), []);
  } },
  { name: 'a Resume Lab PDF with Chinese, Japanese, Korean, emoji and a bold name reads back exactly and keeps Latin text', run: async () => {
    const started = Date.now();
    const result = await renderResumePdf({ template: 'style1', profile: cjkProfile, request: { selectedExperiences: [0, 1], selectedProjects: [0] } });
    const elapsed = Date.now() - started;
    await readBack(result.bytes, CJK_STRINGS.concat(['Taro Yamada', 'Falls']));
    console.log(`resume CJK+emoji: ${result.bytes.length} bytes, ${elapsed} ms`);
  } },
  { name: 'Resume Lab refuses Arabic and Hebrew with a PdfTextError naming them', run: async () => {
    for (const [text, name] of [['مرحبا بالعالم', 'Arabic text (right-to-left)'], ['שלום עולם', 'Hebrew text (right-to-left)']] as const) {
      await assert.rejects(
        renderResumePdf({ template: 'style2', profile: { ...nurse, profileSummary: text }, request: { selectedExperiences: [0], selectedProjects: [] } }),
        (error: unknown) => error instanceof PdfTextError && error.scripts.includes(name),
      );
    }
  } },
  { name: 'a cover letter with Chinese, Japanese, Korean and emoji reads back exactly within 512 KB', run: async () => {
    const letter = [
      'Dear Hiring Team,',
      `${SAMPLES.chinese} ${SAMPLES.emoji}`,
      SAMPLES.japanese,
      `${SAMPLES.korean} ${SAMPLES.mixed}`,
      'Kind regards,',
    ].join('\n');
    const contactDetails = getCoverLetterContactDetails({ name: '山田 太郎 Taro Yamada', email: 'taro@example.org', phone: '0400 333 444' });
    const started = Date.now();
    const rendered = await renderWithCompressionFallback({ coverLetter: letter, company: '北京 Hospital 🚀', contactDetails, paragraphs: letter.split('\n'), formattedDate: '30 December 2026' });
    const elapsed = Date.now() - started;
    await readBack(rendered.bytes, [letter, '山田 太郎 Taro Yamada', '北京 Hospital 🚀']);
    assert.ok(rendered.withinLimit && rendered.bytes.length <= 512 * 1024, `cover letter is ${rendered.bytes.length} bytes`);
    console.log(`cover letter CJK+emoji: ${rendered.bytes.length} bytes (${rendered.presetName}), ${elapsed} ms`);
  } },
  { name: 'a Latin cover letter still uses the same standard font path', run: async () => {
    const letter = 'Dear Hiring Team,\nI would like to apply for the role. Kind regards,';
    const contactDetails = getCoverLetterContactDetails({ name: 'Marcus Whitfield', email: 'marcus@example.org' });
    const rendered = await renderWithCompressionFallback({ coverLetter: letter, company: 'Banksia Grove', contactDetails, paragraphs: letter.split('\n'), formattedDate: '30 December 2026' });
    await readBack(rendered.bytes, [letter, 'Marcus Whitfield']);
    assert.ok(rendered.bytes.length < 60 * 1024, `Latin letter grew to ${rendered.bytes.length} bytes`);
  } },
]);
