import assert from 'node:assert/strict';
import { checkDraftClaims, issueQuotesEvidence } from '../../src/lib/generate/claim-check';

const originalFetch = globalThis.fetch;
const stream = (content: string) => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
const evidence = [{ index: 0, type: 'experience' as const, title: 'Engineer', summary: 'Built an API', description: 'Reduced processing time by 20%.' }];
async function main() {
  process.env.NVIDIA_NIM_EASY_MODELS = 'test-check-model';
  process.env.NVIDIA_NIM_API_KEY_1 = 'check-test-1';
  let prompt = '';
  globalThis.fetch = (async (_url, init) => {
    prompt = JSON.parse(String(init?.body)).messages[0].content;
    return stream(JSON.stringify({ supported: false, issues: ['Led the team', 'Improved reliability'] }));
  }) as typeof fetch;
  const flagged = await checkDraftClaims({ draft: 'I led the team.', evidence, clarificationContext: 'I built the API.' });
  assert.match(flagged.reviewWarning || '', /Led the team/);
  assert.match(prompt, /Reduced processing time by 20%/);
  assert.match(prompt, /I built the API/);

  globalThis.fetch = (async () => stream(JSON.stringify({ supported: true, issues: [] }))) as typeof fetch;
  assert.deepEqual(await checkDraftClaims({ draft: 'I built an API.', evidence }), {});

  globalThis.fetch = (async () => stream('{"unexpected":true}')) as typeof fetch;
  assert.match((await checkDraftClaims({ draft: 'I built an API.', evidence })).reviewWarning || '', /could not complete/i);

  // A failed first attempt is retried once on the second model list before the check is reported unavailable.
  process.env.NVIDIA_NIM_HARD_MODELS = 'test-check-hard-model';
  const models: string[] = [];
  globalThis.fetch = (async (_url, init) => {
    const model = JSON.parse(String(init?.body)).model as string;
    models.push(model);
    return model === 'test-check-hard-model' ? stream(JSON.stringify({ supported: true, issues: [] })) : stream('not json at all');
  }) as typeof fetch;
  assert.deepEqual(await checkDraftClaims({ draft: 'I built an API.', evidence }), {});
  assert.ok(models.includes('test-check-model') && models.includes('test-check-hard-model'), models.join(','));
  delete process.env.NVIDIA_NIM_HARD_MODELS;

  // A flagged claim is a false alarm only when the CV states it, including its action verb.
  const cvManaged = JSON.stringify([{ title: 'Engineering manager', type: 'experience', summary: 'Managed the payments team through the platform migration', description: 'Delivered on time.' }]);
  const cvLed = JSON.stringify([{ title: 'Engineering lead', type: 'experience', summary: 'Led the payments team through the platform migration', description: '' }]);
  const cvDelivered = JSON.stringify([{ title: 'Engineer', type: 'experience', summary: 'Delivered the platform migration', description: '' }]);
  assert.equal(issueQuotesEvidence("'Led the payments team through the platform migration' is unsupported", cvManaged), false, 'Led vs Managed must stay flagged');
  assert.equal(issueQuotesEvidence("'Ran the payments team through the platform migration' is unsupported", cvManaged), false, 'Ran vs Managed must stay flagged');
  assert.equal(issueQuotesEvidence("'Managed the payments team through the platform migration' is unsupported", cvManaged), true, 'identical wording is suppressed');
  assert.equal(issueQuotesEvidence("'Leading the payments team through the platform migration' is unsupported", cvLed), true, 'same verb family, different tense, is suppressed');
  assert.equal(issueQuotesEvidence("'Won the payments award through the platform migration' is unsupported", cvDelivered), false, 'a missing achievement verb stays flagged');
  assert.equal(issueQuotesEvidence("'Reduced processing time by 20%' is unsupported", JSON.stringify(evidence)), true, 'existing near-verbatim suppression still works');

  // End to end: a verb mismatch reaches the candidate; a near-verbatim CV match and a plain non-claim remark do not.
  const managedEvidence = [{ index: 0, type: 'experience' as const, title: 'Engineering manager', summary: 'Managed the payments team through the platform migration', description: 'Delivered on time.' }];
  globalThis.fetch = (async () => stream(JSON.stringify({ supported: false, issues: ["'Led the payments team through the platform migration' is unsupported"] }))) as typeof fetch;
  assert.match((await checkDraftClaims({ draft: 'I led the payments team.', evidence: managedEvidence })).reviewWarning || '', /Led the payments team/);
  globalThis.fetch = (async () => stream(JSON.stringify({ supported: false, issues: ["'Reduced processing time by 20%' is unsupported"] }))) as typeof fetch;
  assert.deepEqual(await checkDraftClaims({ draft: 'I reduced processing time by 20%.', evidence }), {});
  globalThis.fetch = (async () => stream(JSON.stringify({ supported: false, issues: ['Claims about the role'] }))) as typeof fetch;
  assert.deepEqual(await checkDraftClaims({ draft: 'The role is a fit.', evidence }), {});

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(checkDraftClaims({ draft: 'Text', evidence, signal: controller.signal }), /cancelled/i);
  console.log('Claim check tests passed');
}
main().finally(() => { globalThis.fetch = originalFetch; delete process.env.NVIDIA_NIM_API_KEY_1; delete process.env.NVIDIA_NIM_EASY_MODELS; }).catch((error) => { console.error(error); process.exitCode = 1; });
