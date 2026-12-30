// Offline checks for the Auto Apply letter guards (pure functions, no model calls).
// Run: node -r tsconfig-paths/register -r sucrase/register/ts tests/generate/letter-guard-tests.ts
// The two "Run 1" checks reproduce the 2026-11-07 eval failures and fail until the repair in
// src/lib/cover-letter-service.ts is changed (see the proposed diff). The other checks must keep passing.
import { findLetterDefects, findUnsupportedClaims, repairLetterStructure } from '../../src/lib/cover-letter-service';
import { extractLetterParagraphs } from '../../src/lib/resume/cover-letter-pdf';
import { getCoverLetterContactDetails } from '../../src/lib/cover-letter';

const contacts = getCoverLetterContactDetails({ name: 'Priya Raman', phone: '0400 111 222', email: 'priya.raman@example.com', linkedin: 'https://www.linkedin.com/in/priya-raman-example' });
const paragraphsOf = (coverLetter: string, company = 'Acme Pty Ltd') => extractLetterParagraphs({ coverLetter, company, profile: contacts });

const NAME = 'Alex Tester';
const CLOSE = 'I would welcome the opportunity to discuss how my experience fits the role.';
const northwind = { company: 'Northwind Labs', title: 'AI Engineer' };
const contoso = { company: 'Contoso Cloud', title: 'Senior Machine Learning Engineer' };
const thirdPerson = (defects: string[]) => defects.some((defect) => /third person/.test(defect));
const signOff = (defects: string[]) => defects.some((defect) => /sign-off/.test(defect));

const cases: Array<[string, () => void]> = [
  ['detector flags the applicant name used in a body sentence', () => {
    const letter = `Dear Hiring Manager,\n\nI am applying for the ${northwind.title} role at ${northwind.company}. Alex Tester designed and built a Python service.\n\n${CLOSE}\n\nAlex Tester\nalex@example.com`;
    if (!thirdPerson(findLetterDefects(letter, NAME, northwind.company, northwind.title))) throw new Error('third-person defect not detected');
  }],
  ['repair rewrites a body sentence that starts with the applicant name (Run 1 Northwind)', () => {
    const letter = `Dear Hiring Manager,\n\nI am applying for the ${northwind.title} role at ${northwind.company}. Alex Tester designed and built a Python service.\n\n${CLOSE}\n\nAlex Tester\nalex@example.com`;
    const fixed = repairLetterStructure(letter, NAME, northwind.company, northwind.title);
    if (thirdPerson(findLetterDefects(fixed, NAME, northwind.company, northwind.title))) throw new Error('third-person defect survives repair');
  }],
  ['repair moves a name block that sits above the closing sentence (Run 1 Contoso)', () => {
    const letter = `Dear Hiring Manager,\n\nI am applying for the ${contoso.title} role at ${contoso.company}. I built a Python service that routes support tickets.\n\nAlex Tester  \nalex@example.com\n\n${CLOSE}`;
    const fixed = repairLetterStructure(letter, NAME, contoso.company, contoso.title);
    if (signOff(findLetterDefects(fixed, NAME, contoso.company, contoso.title))) throw new Error('sign-off defect survives repair');
  }],
  ['a normal sign-off passes unchanged', () => {
    const letter = `Dear Hiring Manager,\n\nI am applying for the ${contoso.title} role at ${contoso.company}. I built a Python service that routes support tickets.\n\n${CLOSE}\n\nSincerely,\nAlex Tester`;
    const fixed = repairLetterStructure(letter, NAME, contoso.company, contoso.title);
    if (signOff(findLetterDefects(fixed, NAME, contoso.company, contoso.title))) throw new Error('normal sign-off flagged');
  }],
  ['a name on the sign-off line is not treated as third person', () => {
    const letter = `Dear Hiring Manager,\n\nI am applying for the ${contoso.title} role at ${contoso.company}. I built a Python service that routes support tickets.\n\n${CLOSE}\n\nSincerely,\nAlex Tester`;
    if (thirdPerson(findLetterDefects(letter, NAME, contoso.company, contoso.title))) throw new Error('sign-off name flagged as third person');
  }],
  ['an unlisted third-person form stays flagged after repair (no unsafe rewrite)', () => {
    const letter = `Dear Hiring Manager,\n\nI am applying for the role at ${contoso.company}. Alex Tester's Python service routes support tickets.\n\n${CLOSE}\n\nAlex Tester\nalex@example.com`;
    const fixed = repairLetterStructure(letter, NAME, contoso.company, contoso.title);
    if (!thirdPerson(findLetterDefects(fixed, NAME, contoso.company, contoso.title))) throw new Error('unexpected rewrite of possessive form');
  }],
  ['an invented employer, team size or profession is flagged, and the same facts from the CV are not', () => {
    const nurse = { name: 'Ana Reyes', skills: 'wound care', profileSummary: 'Registered nurse', projects: [], experiences: [{ _id: '64af40aa0040', companyName: "St Mary's Hospital", role: 'Registered Nurse', description: 'Cared for 12 patients a shift. Trained 3 graduates.', timeFrom: '2019', timeTo: '2023' }] } as never;
    const claims = (text: string) => findUnsupportedClaims(text, nurse, 'Mercy Health', 'We need a nurse.', 'Nurse');
    for (const text of ['I am a doctor.', 'I am a qualified structural engineer.', 'I worked at Google.', 'I have worked as a ward nurse for Royal Perth Hospital.', 'I led a team of 40 engineers.', 'I trained forty graduates.']) if (!claims(text).length) throw new Error(`not flagged: ${text}`);
    for (const text of ["I worked at St Mary's Hospital.", 'I am a registered nurse.', 'I cared for 12 patients a shift.', 'I trained three graduates.', 'I enjoy working with people.', 'I would like to work for Mercy Health.', 'I supported senior staff and new members.']) if (claims(text).length) throw new Error(`wrongly flagged: ${text} ${claims(text)}`);
  }],
  ['a first body paragraph that mentions LinkedIn is kept whole', () => {
    const body = ['I found this role on LinkedIn and it matches my background.', 'At Harbourline I rebuilt the settlement service.', 'I would welcome a call.'];
    const got = paragraphsOf(body.join('\n\n'));
    if (JSON.stringify(got) !== JSON.stringify(body)) throw new Error(JSON.stringify(got));
  }],
  ['a body paragraph with an email, website, phone or @ inside a sentence is kept', () => {
    const body = ['Email me at priya.raman@example.com if a call suits.', 'See www.example.com for my projects.', 'Call 0400 111 222 after 5pm, or reply here.'];
    const got = paragraphsOf(body.join('\n\n'));
    if (JSON.stringify(got) !== JSON.stringify(body)) throw new Error(JSON.stringify(got));
  }],
  ['a body paragraph with a date inside a sentence is kept', () => {
    const body = ['I joined on 3 March 2020 and rebuilt the service.', 'I would welcome a call.'];
    const got = paragraphsOf(body.join('\n\n'));
    if (JSON.stringify(got) !== JSON.stringify(body)) throw new Error(JSON.stringify(got));
  }],
  ['a real letterhead, date and recipient block are removed, and the body stays', () => {
    const letter = 'Priya Raman\n0400 111 222 | priya.raman@example.com\n\n5 March 2026\n\nHiring Manager\nAcme Pty Ltd\n\nI found this role on LinkedIn.\n\nI would welcome a call.';
    const got = paragraphsOf(letter);
    if (JSON.stringify(got) !== JSON.stringify(['I found this role on LinkedIn.', 'I would welcome a call.'])) throw new Error(JSON.stringify(got));
  }],
  ['a labelled letterhead is removed', () => {
    const got = paragraphsOf('Priya Raman\nPhone: 0400 111 222\nEmail: priya.raman@example.com\n\nAt Harbourline I rebuilt the settlement service.');
    if (JSON.stringify(got) !== JSON.stringify(['At Harbourline I rebuilt the settlement service.'])) throw new Error(JSON.stringify(got));
  }],
  ['a body block with a recipient-like first line keeps its sentences', () => {
    const got = paragraphsOf('Hiring Manager\nI would love to help the team with its releases.\n\nI would welcome a call.');
    if (!got.join(' ').includes('I would love to help the team with its releases.')) throw new Error(JSON.stringify(got));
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
console.log(failed ? `${failed} of ${cases.length} letter guard checks failed` : `Letter guard tests passed (${cases.length})`);
process.exitCode = failed ? 1 : 0;
