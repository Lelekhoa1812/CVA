// Offline checks for the rule-based claim warnings on /generate cover letters and employer answers (no model calls).
// Run: node -r tsconfig-paths/register -r sucrase/register/ts tests/generate/studio-claims-tests.ts
import assert from 'node:assert/strict';
import { studioClaimWarnings } from '../../src/lib/generate/studio-claims';

const profile = {
  name: 'Alex Tester',
  skills: 'Excel, SQL, stakeholder engagement, reporting',
  experiences: [
    {
      companyName: 'Northwind Health',
      role: 'Health Data Analyst',
      description: 'Ran weekly reporting for four clinics using Excel and SQL. Worked with clinic managers on stakeholder engagement.',
      summary: '',
    },
  ],
  projects: [],
};

const ACME = { company: 'Acme Pty Ltd', jobDescription: 'Health Data Analyst. Build reporting for clinics and work with stakeholders.' };

function main() {
  // Empty text and an empty profile give nothing to flag and do not throw.
  assert.deepEqual(studioClaimWarnings({ text: '   ', kind: 'letter', profile, ...ACME }), []);
  assert.doesNotThrow(() => studioClaimWarnings({ text: 'I ran reporting for clinics.', kind: 'letter', profile: null }));

  // A letter that restates the profile is not flagged.
  const grounded = 'Dear Hiring Manager,\n\nI ran weekly reporting for four clinics using Excel and SQL, and I worked with clinic managers on stakeholder engagement.\n\nKind regards,\nAlex';
  assert.deepEqual(studioClaimWarnings({ text: grounded, kind: 'letter', profile, ...ACME }), []);

  // Non-claims about the applicant's interest are not flagged.
  const interest = 'Dear Hiring Manager,\n\nI am keen to join Acme and would welcome the chance to talk about the role.\n\nKind regards,\nAlex';
  assert.deepEqual(studioClaimWarnings({ text: interest, kind: 'letter', profile, ...ACME }), []);

  // An invented figure is named in plain words.
  const figure = 'Dear Hiring Manager,\n\nI cut onboarding time by 40% at Northwind Health.\n\nKind regards,\nAlex';
  const figureWarnings = studioClaimWarnings({ text: figure, kind: 'letter', profile, ...ACME });
  assert.ok(figureWarnings.some((item) => item.includes('40%') && item.endsWith('is not in your profile')), figureWarnings.join(' | '));

  // An invented headcount and an invented past employer are flagged.
  const team = 'Dear Hiring Manager,\n\nI led a team of 12 staff at Northwind Health.\n\nI have worked at Globex Corporation for three years.\n\nKind regards,\nAlex';
  const teamWarnings = studioClaimWarnings({ text: team, kind: 'letter', profile, ...ACME });
  assert.ok(teamWarnings.some((item) => item.includes('12 staff')), teamWarnings.join(' | '));
  assert.ok(teamWarnings.some((item) => item.includes('Globex Corporation')), teamWarnings.join(' | '));

  // A credential the profile does not show is flagged.
  const licence = 'Dear Hiring Manager,\n\nI hold a current forklift licence, which suits warehouse reporting.\n\nKind regards,\nAlex';
  assert.ok(studioClaimWarnings({ text: licence, kind: 'letter', profile, ...ACME }).some((item) => item.includes('forklift')));

  // An employer answer is checked too, with the same plain wording.
  const answer = 'I managed 12 staff across the reporting team, and I cut turnaround by 40%.';
  const answerWarnings = studioClaimWarnings({ text: answer, kind: 'answer', profile, ...ACME });
  assert.ok(answerWarnings.some((item) => item.includes('12 staff')), answerWarnings.join(' | '));
  assert.ok(answerWarnings.some((item) => item.includes('40%')), answerWarnings.join(' | '));

  // A single-paragraph answer about a thin profile is read as a body, so invented detail is caught too.
  const thin = { name: 'Alex Tester', skills: '', experiences: [], projects: [] };
  const thinAnswer = 'I designed a bespoke underwater telemetry dashboard for coral reef monitoring.';
  assert.ok(studioClaimWarnings({ text: thinAnswer, kind: 'answer', profile: thin, ...ACME }).length > 0, 'thin-profile answer should be flagged');

  // Each item appears once and the list is short enough to read beside the text.
  const repeated = 'Dear Hiring Manager,\n\nI cut onboarding time by 40% and then cut it by 40% again.\n\nI cut costs by 15%, 22%, 31%, 47%, 58% and 63%.\n\nKind regards,\nAlex';
  const many = studioClaimWarnings({ text: repeated, kind: 'letter', profile, ...ACME });
  assert.equal(new Set(many).size, many.length, 'no duplicate items');
  assert.ok(many.length <= 6, `at most six items, got ${many.length}`);

  console.log('studio claim warning checks passed');
}

main();
