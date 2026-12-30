// Offline checks for which letter lines are front matter (letterhead, date, recipient) and which are body text.
// Run: node -r tsconfig-paths/register -r sucrase/register/ts tests/generate/cover-letter-layout-tests.ts
// Front matter is removed only when it is whole lines at the start of the letter. Any sentence stays in the body.
import { extractLetterParagraphs } from '../../src/lib/resume/cover-letter-pdf';
import { getCoverLetterContactDetails } from '../../src/lib/cover-letter';

const contacts = getCoverLetterContactDetails({ name: 'Liam Le', phone: '0412 345 678', email: 'liam@example.com', linkedin: 'https://www.linkedin.com/in/liam-le' });
const paragraphsOf = (coverLetter: string, company = 'Acme Pty Ltd') => extractLetterParagraphs({ coverLetter, company, profile: contacts });

const SALUTATION = 'Dear Hiring Manager,';
const BODY_ONE = 'I have led payroll migrations for five years and want to bring that discipline to your team.';
const BODY_TWO = 'My recent work at Beta reduced month-end close time by 30 percent.';
const CLOSE = 'Kind regards,\nLiam Le';
const body = `${BODY_ONE}\n\n${BODY_TWO}`;
const letter = (front: string) => `${front}\n\n${SALUTATION}\n\n${body}\n\n${CLOSE}`;

/** The letter must come out as the salutation, the two body paragraphs and the close, with nothing else. */
const expectedBody = [SALUTATION, BODY_ONE, BODY_TWO, 'Kind regards,\nLiam Le'];
const onlyBody = (coverLetter: string, company?: string) => JSON.stringify(paragraphsOf(coverLetter, company)) === JSON.stringify(expectedBody);

const cases: Array<[string, () => void]> = [
  // Letterheads that carry a full street address
  ['a letterhead with a full street address is not printed in the body', () => {
    const got = paragraphsOf(letter('Liam Le\n0412 345 678 | liam@example.com\nUnit 3, 45 George Street, Parramatta NSW 2150\n\n15 December 2026\n\nAcme Pty Ltd'));
    if (got.some((paragraph) => /George Street/.test(paragraph))) throw new Error(JSON.stringify(got));
  }],
  ['a letterhead with an Address line is not printed in the body', () => {
    const got = paragraphsOf(letter('Liam Le\nPhone: 0412 345 678 | Email: liam@example.com\nAddress: 45 George St, Parramatta NSW 2150\n\n15 December 2026\n\nAcme Pty Ltd'));
    if (got.some((paragraph) => /George St/.test(paragraph))) throw new Error(JSON.stringify(got));
  }],
  ['a letterhead with a PO Box and a suite line is not printed in the body', () => {
    if (!onlyBody(letter('Liam Le\n0412 345 678 | liam@example.com\nSuite 4/120 King Street, Sydney NSW 2000\n\n15 December 2026\n\nAcme Pty Ltd'))) {
      throw new Error(JSON.stringify(paragraphsOf(letter('Liam Le\n0412 345 678 | liam@example.com\nSuite 4/120 King Street, Sydney NSW 2000\n\n15 December 2026\n\nAcme Pty Ltd'))));
    }
  }],
  // Date lines
  ['a date line with a place, such as "Sydney, 15 December 2026", is front matter', () => {
    if (!onlyBody(letter('Liam Le\n0412 345 678 | liam@example.com\n\nSydney, 15 December 2026\n\nAcme Pty Ltd'))) throw new Error(JSON.stringify(paragraphsOf(letter('Sydney, 15 December 2026'))));
  }],
  ['a numeric date line, such as 30/12/2026, is front matter', () => {
    if (!onlyBody(letter('Liam Le\n0412 345 678 | liam@example.com\n\n30/12/2026\n\nAcme Pty Ltd'))) throw new Error(JSON.stringify(paragraphsOf(letter('30/12/2026'))));
  }],
  ['numeric dates with dashes or dots, and an ordinal day, are front matter', () => {
    for (const date of ['30-12-2026', '30.12.2026', '1st March 2027', 'Sydney, 2nd March 2027']) {
      if (!onlyBody(letter(`${date}\n\nAcme Pty Ltd`))) throw new Error(`${date}: ${JSON.stringify(paragraphsOf(letter(`${date}\n\nAcme Pty Ltd`)))}`);
    }
  }],
  // Recipient blocks
  ['a long recipient address with a level and a postcode is front matter', () => {
    if (!onlyBody(letter('15 December 2026\n\nHiring Manager\nAcme Pty Ltd\nLevel 4, 100 Collins Street, Melbourne VIC 3000'))) {
      throw new Error(JSON.stringify(paragraphsOf(letter('15 December 2026\n\nHiring Manager\nAcme Pty Ltd\nLevel 4, 100 Collins Street, Melbourne VIC 3000'))));
    }
  }],
  ['a recipient block with a PO Box is front matter', () => {
    if (!onlyBody(letter('Sydney, 15 December 2026\n\nHiring Team\nAcme Pty Ltd\nPO Box 1234, Sydney NSW 2001'))) {
      throw new Error(JSON.stringify(paragraphsOf(letter('Sydney, 15 December 2026\n\nHiring Team\nAcme Pty Ltd\nPO Box 1234, Sydney NSW 2001'))));
    }
  }],
  ['a salutation is never treated as a recipient line', () => {
    const got = paragraphsOf(`15 December 2026\n\nDear Hiring Manager\n\n${body}\n\n${CLOSE}`);
    if (!got.includes('Dear Hiring Manager')) throw new Error(JSON.stringify(got));
  }],
  // Whole real layouts
  ['a full Australian layout: contacts, Address line, date with place, recipient with address', () => {
    const front = 'Liam Le\n0412 345 678 | liam@example.com | linkedin.com/in/liam-le\nAddress: Unit 3, 45 George Street, Parramatta NSW 2150\n\nSydney, 15 December 2026\n\nHiring Manager\nAcme Pty Ltd\nLevel 4, 100 Collins Street, Melbourne VIC 3000';
    if (!onlyBody(letter(front))) throw new Error(JSON.stringify(paragraphsOf(letter(front))));
  }],
  ['a layout with no letterhead, only a date and a company line', () => {
    if (!onlyBody(letter('15 December 2026\n\nAcme Pty Ltd'))) throw new Error(JSON.stringify(paragraphsOf(letter('15 December 2026\n\nAcme Pty Ltd'))));
  }],
  ['a layout with no date, only a letterhead and a recipient', () => {
    if (!onlyBody(letter('Liam Le\n0412 345 678 | liam@example.com\nUnit 3, 45 George Street, Parramatta NSW 2150\n\nHiring Manager\nAcme Pty Ltd'))) {
      throw new Error(JSON.stringify(paragraphsOf(letter('Liam Le\n0412 345 678 | liam@example.com\nUnit 3, 45 George Street, Parramatta NSW 2150\n\nHiring Manager\nAcme Pty Ltd'))));
    }
  }],
  // Body text is never dropped
  ['a body paragraph that mentions LinkedIn, email, a date and an address inside a sentence stays', () => {
    const sentence = 'My LinkedIn is linkedin.com/in/liam-le and you can email liam@example.com about my start on 15 December 2026 at 45 George Street, Parramatta NSW 2150.';
    const got = paragraphsOf(`Liam Le\n0412 345 678 | liam@example.com\n\n15 December 2026\n\n${SALUTATION}\n\n${sentence}\n\n${CLOSE}`);
    if (!got.includes(sentence)) throw new Error(JSON.stringify(got));
  }],
  ['a first body paragraph that starts with a date sentence without punctuation stays', () => {
    const first = 'On 15 December 2026 I joined Beta to lead its payroll team';
    const got = paragraphsOf(`${SALUTATION}\n\n${first}\n\n${BODY_TWO}\n\n${CLOSE}`);
    if (!got.includes(first)) throw new Error(JSON.stringify(got));
  }],
  ['a first body block with a place and date inside a sentence stays', () => {
    const first = 'Sydney, 15 December 2026 is the date I will start, if you agree';
    const got = paragraphsOf(`${first}\n\n${SALUTATION}\n\n${body}\n\n${CLOSE}`);
    if (!got.includes(first)) throw new Error(JSON.stringify(got));
  }],
  ['an address-like first line with no letterhead or date stays in the body', () => {
    const first = 'Unit 3, 45 George Street, Parramatta NSW 2150';
    const got = paragraphsOf(`${first}\n\n${SALUTATION}\n\n${body}\n\n${CLOSE}`);
    if (!got.includes(first)) throw new Error(JSON.stringify(got));
  }],
  ['a body sentence that ends with an address and a full stop stays after a recipient block', () => {
    const sentence = 'I can relocate to the Melbourne office at Level 4, 100 Collins Street, Melbourne VIC 3000 within a month.';
    const got = paragraphsOf(`Hiring Manager\nAcme Pty Ltd\n\n${SALUTATION}\n\n${sentence}\n\n${CLOSE}`);
    if (!got.includes(sentence)) throw new Error(JSON.stringify(got));
  }],
  // Attention and Attn recipient lines
  ['an Attention line in the recipient block at the start is front matter, not body text', () => {
    if (!onlyBody(letter('15 December 2026\n\nAttention: Jane Smith\nAcme Pty Ltd\nLevel 4, 100 Collins Street, Melbourne VIC 3000'))) {
      throw new Error(JSON.stringify(paragraphsOf(letter('15 December 2026\n\nAttention: Jane Smith\nAcme Pty Ltd\nLevel 4, 100 Collins Street, Melbourne VIC 3000'))));
    }
  }],
  ['an Attn line with no date is front matter too', () => {
    if (!onlyBody(letter('Attn: Hiring Manager\nAcme Pty Ltd'))) throw new Error(JSON.stringify(paragraphsOf(letter('Attn: Hiring Manager\nAcme Pty Ltd'))));
  }],
  ['an Attention line followed by a sentence is body text and is kept', () => {
    const sentence = 'Attention: I can start in March and I would welcome a call.';
    const got = paragraphsOf(`${sentence}\n\n${SALUTATION}\n\n${body}\n\n${CLOSE}`);
    if (!got.includes(sentence)) throw new Error(JSON.stringify(got));
  }],
  ['an Attention line in the middle of the letter is body text and is kept', () => {
    const got = paragraphsOf(`${SALUTATION}\n\nAttention: Jane Smith\n\n${body}\n\n${CLOSE}`);
    if (!got.includes('Attention: Jane Smith')) throw new Error(JSON.stringify(got));
  }],
];

let failed = 0;
for (const [name, run] of cases) {
  try {
    run();
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${(error as Error).message}`);
  }
}
console.log(failed ? `${failed} of ${cases.length} cover letter layout checks failed` : `Cover letter layout tests passed (${cases.length})`);
process.exitCode = failed ? 1 : 0;
