import assert from 'node:assert/strict';
import { extractJsonCandidate, generateJsonSafe, getModel, withAiBudget } from '../../src/lib/ai';

type Fetch = typeof globalThis.fetch;
const originalFetch = globalThis.fetch;
const request = (signal?: AbortSignal) => getModel('easy').generateContent({ contents: [{ role: 'user', parts: [{ text: 'hello' }] }], signal });
const makeStream = (chunks: string[]) => new Response(new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk)); controller.close(); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
const ok = () => makeStream(['data: {"choices":[{"delta":{"content":"hi"},"finish_reason":null}]}\n\n', 'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n']);
const setKeys = (...keys: string[]) => { for (let i = 1; i <= 9; i++) process.env[`NVIDIA_NIM_API_KEY_${i}`] = keys[i - 1] || ''; };
const keyOf = (init?: RequestInit) => (init?.headers as Record<string, string>).Authorization.slice(7);

/** MOCK fetch throughout: no provider is called. */
async function cascadeTests() {
  const FALLBACK_VARS = ['FREEROUTER_API_KEY', 'FREEROUTER_BASE_URL', 'MISTRAL_API_KEY_1', 'GEMINI_API_KEY_1', 'AI_FALLBACK_PROVIDERS'];
  const hosts: string[] = [];
  const bodies: Array<{ model: string; messages: unknown }> = [];
  const record = (reply: (host: string, init?: RequestInit) => Promise<Response> | Response) => {
    hosts.length = 0; bodies.length = 0;
    globalThis.fetch = (async (url, init) => { const host = new URL(String(url)).host; hosts.push(host); bodies.push(JSON.parse(String(init?.body))); return reply(host, init); }) as Fetch;
  };
  process.env.NVIDIA_NIM_EASY_MODELS = 'model-a';
  process.env.FREEROUTER_API_KEY = 'fr-key';
  process.env.FREEROUTER_BASE_URL = 'https://gateway.example';
  process.env.MISTRAL_API_KEY_1 = 'mi-key';
  process.env.GEMINI_API_KEY_1 = 'ge-key';

  setKeys('nim-ok');
  record(() => ok());
  assert.equal((await request()).response.provider, 'nvidia');
  assert.deepEqual(hosts, ['integrate.api.nvidia.com'], 'a healthy NIM answers alone');

  setKeys('nim-down');
  record((host) => (host.includes('nvidia') ? new Response('', { status: 503 }) : ok()));
  assert.equal((await request()).response.provider, 'freerouter');
  assert.deepEqual(hosts, ['integrate.api.nvidia.com', 'gateway.example'], 'FreeRouter is second');
  assert.equal(bodies[1].model, 'fr-fast');

  setKeys('nim-down-2');
  record((host) => (host.includes('generativelanguage') ? ok() : new Response('', { status: 503 })));
  assert.equal((await request()).response.provider, 'gemini');
  assert.equal(hosts.at(-1), 'generativelanguage.googleapis.com', 'Gemini is the last resort');
  assert.ok(hosts.indexOf('api.mistral.ai') < hosts.indexOf('generativelanguage.googleapis.com'));

  // A NIM model id forced by a caller must not be sent to another provider.
  setKeys('nim-down-3');
  process.env.FREEROUTER_API_KEY = 'fr-key-2';
  record((host) => (host.includes('nvidia') ? new Response('', { status: 404 }) : ok()));
  await getModel('easy').generateContent({ contents: [{ role: 'user', parts: [{ text: 'x' }] }], modelOverride: 'nim/only' });
  assert.deepEqual(bodies.map((body) => body.model), ['nim/only', 'fr-fast']);

  // A caller with 9 s of patience still reaches the second provider when NIM hangs.
  setKeys('nim-hang');
  process.env.FREEROUTER_API_KEY = 'fr-key-3';
  record((host, init) => (host.includes('nvidia') ? new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })) : ok()));
  const started = Date.now();
  assert.equal((await getModel('easy').generateContent({ contents: [{ role: 'user', parts: [{ text: 'x' }] }], timeoutMs: 9_000 })).response.provider, 'freerouter');
  assert.ok(Date.now() - started < 5_000, 'NIM keeps only its share of a short budget');

  // Empty keep-alive events are not progress: a stuck stream is left for the next provider.
  setKeys('nim-stuck');
  process.env.FREEROUTER_API_KEY = 'fr-key-stuck';
  process.env.NVIDIA_NIM_IDLE_TIMEOUT_S = '1';
  record((host, init) => {
    if (!host.includes('nvidia')) return ok();
    return new Response(new ReadableStream({ start(controller) {
      const beat = setInterval(() => controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"role":"assistant","content":""},"finish_reason":null}]}\n\n')), 100);
      init?.signal?.addEventListener('abort', () => { clearInterval(beat); controller.error(new Error('aborted')); }, { once: true });
    } }));
  });
  const stuckAt = Date.now();
  assert.equal((await request()).response.provider, 'freerouter');
  assert.ok(Date.now() - stuckAt < 4_000, 'a stream of keep-alives ends at the idle limit');
  delete process.env.NVIDIA_NIM_IDLE_TIMEOUT_S;

  // A model that streams its reasoning without ever answering must not use up the whole request.
  setKeys('nim-thinks');
  process.env.FREEROUTER_API_KEY = 'fr-key-3b';
  record((host, init) => {
    if (!host.includes('nvidia')) return ok();
    let timer: ReturnType<typeof setInterval>;
    return new Response(new ReadableStream({
      start(controller) {
        timer = setInterval(() => controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"reasoning_content":"hmm"}}]}\n\n')), 50);
        init?.signal?.addEventListener('abort', () => { clearInterval(timer); controller.error(new Error('aborted')); }, { once: true });
      },
    }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  assert.equal((await getModel('easy').generateContent({ contents: [{ role: 'user', parts: [{ text: 'x' }] }], timeoutMs: 3_000 })).response.provider, 'freerouter');

  // A model that hung is slow on every key: the next request goes straight to a provider that answers, and it is asked again only when nobody else can.
  process.env.NVIDIA_NIM_EASY_MODELS = 'model-hangs';
  setKeys('nim-slow-1,nim-slow-2');
  process.env.FREEROUTER_API_KEY = 'fr-key-slow';
  const realNow = Date.now;
  let ahead = 0;
  Date.now = () => realNow() + ahead;
  try {
    record((host) => { if (!host.includes('nvidia')) return ok(); ahead += 20_000; throw new Error('dropped'); });
    assert.equal((await getModel('easy').generateContent({ contents: [{ role: 'user', parts: [{ text: 'x' }] }], timeoutMs: 120_000 })).response.provider, 'freerouter');
    record(() => ok());
    assert.equal((await request()).response.provider, 'freerouter');
    assert.deepEqual(hosts, ['gateway.example'], 'a second key does not pay for the same wait');
    ahead += 30_000;
    record((host) => (host.includes('nvidia') ? ok() : new Response('', { status: 503 })));
    assert.equal((await request()).response.provider, 'nvidia', 'a resting model is still the last hope');
    record(() => ok());
    assert.equal((await request()).response.provider, 'nvidia', 'an answer ends the rest');
  } finally { Date.now = realNow; process.env.NVIDIA_NIM_EASY_MODELS = 'model-a'; }

  // Images go only to models that can see.
  setKeys('nim-down-4');
  process.env.FREEROUTER_API_KEY = 'fr-key-4';
  record((host) => (host.includes('nvidia') ? new Response('', { status: 503 }) : ok()));
  await getModel('document').generateContent({ contents: [{ role: 'user', parts: [{ inlineData: { data: 'AA', mimeType: 'image/png' } }] }] });
  assert.equal(bodies.at(-1)?.model, 'fr-vision');

  // Turned off, and a plain-http gateway, both mean no fallback.
  process.env.AI_FALLBACK_PROVIDERS = 'none';
  setKeys('nim-down-5');
  record(() => new Response('', { status: 503 }));
  await assert.rejects(request());
  assert.ok(hosts.every((host) => host.includes('nvidia')));
  process.env.AI_FALLBACK_PROVIDERS = 'freerouter';
  process.env.FREEROUTER_BASE_URL = 'http://gateway.example';
  setKeys('nim-down-6');
  await assert.rejects(request());
  assert.ok(hosts.every((host) => host.includes('nvidia')), 'a key never leaves over plain http');

  FALLBACK_VARS.forEach((name) => { delete process.env[name]; });
  setKeys('budget');
  globalThis.fetch = (async (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))) as Fetch;
  const budgetStart = Date.now();
  await assert.rejects(withAiBudget(1_000, () => generateJsonSafe('easy', 'x')));
  assert.ok(Date.now() - budgetStart < 3_000, 'a route budget bounds every retry inside it');

  setKeys('think');
  globalThis.fetch = (async () => makeStream(['data: {"choices":[{"delta":{"content":"<think>{plan}</think>{\\"a\\":1}"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'])) as Fetch;
  assert.deepEqual(await generateJsonSafe('easy', 'x'), { a: 1 }, 'model thinking never reaches the parser');
}

async function main() {
  process.env.AI_LOG = 'off';
  process.env.NVIDIA_NIM_EASY_MODELS = 'model-a,model-b';
  setKeys('fragment');
  globalThis.fetch = (async () => makeStream(['da', 'ta: {"choices":[{"delta":{"content":"hé', 'llo"}}]}\r\n\r\ndata: {"choices":[{"finish_reason":"stop"}]}\r\n\r\ndata: [DO', 'NE]\r\n\r\n'])) as Fetch;
  assert.equal((await request()).response.text(), 'héllo');

  const contentEvent = (content: string, finished = false) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: finished ? 'stop' : null }] })}`;
  const sliceEdge = 'x'.repeat(65_535 - 'data: {"choices":[{"delta":{"content":"'.length) + 'é';
  setKeys('byte-slice-boundary');
  globalThis.fetch = (async () => makeStream([`${contentEvent(sliceEdge, true)}\r\n\r\n`])) as Fetch;
  assert.ok((await request()).response.text() === sliceEdge, 'a UTF-8 character can straddle a decoder slice');

  const separatorEdge = 'x'.repeat(65_535 - contentEvent('').length);
  setKeys('separator-slice-boundary');
  globalThis.fetch = (async () => makeStream([`${contentEvent(separatorEdge)}\r\n\r\n${contentEvent('end', true)}\r\n\r\n`])) as Fetch;
  assert.ok((await request()).response.text() === separatorEdge + 'end', 'a CRLF separator can straddle a decoder slice');

  const maximumAnswer = 'x'.repeat(400_000);
  process.env.NVIDIA_NIM_EASY_MODELS = 'model-a';
  setKeys('answer-boundary');
  globalThis.fetch = (async () => makeStream([`${contentEvent(maximumAnswer, true)}\n\ndata: [DONE]\n\n`])) as Fetch;
  assert.equal((await request()).response.text().length, maximumAnswer.length);
  globalThis.fetch = (async () => makeStream([`${contentEvent(maximumAnswer)}\n\n`, contentEvent('x', true)])) as Fetch;
  await assert.rejects(request(), /response was too long/);

  setKeys('event-boundary');
  globalThis.fetch = (async () => makeStream([`${': '.padEnd(2_500_000, ' ')}\n\n${contentEvent('hi', true)}\n\n`])) as Fetch;
  await assert.rejects(request(), /streaming event was too long/);

  process.env.NVIDIA_NIM_EASY_MODELS = 'model-a';
  setKeys('rate-1', 'rate-2');
  const attempts: string[] = [];
  globalThis.fetch = (async (_url, init) => { const key = keyOf(init); attempts.push(key); return attempts.length === 1 ? new Response('', { status: 429 }) : ok(); }) as Fetch;
  assert.equal((await request()).response.text(), 'hi');
  assert.deepEqual(new Set(attempts), new Set(['rate-1', 'rate-2']));

  process.env.NVIDIA_NIM_EASY_MODELS = 'model-a,model-b';
  setKeys('cascade-1', 'cascade-2');
  const models: string[] = [];
  globalThis.fetch = (async (_url, init) => { const model = JSON.parse(String(init?.body)).model; models.push(model); return model === 'model-a' ? new Response('', { status: 429 }) : ok(); }) as Fetch;
  assert.equal((await request()).response.text(), 'hi');
  assert.deepEqual(models, ['model-a', 'model-b']);

  setKeys('stall-1', 'stall-2');
  process.env.NVIDIA_NIM_FIRST_TOKEN_TIMEOUT_S = '1';
  const stalledModels: string[] = [];
  globalThis.fetch = (async (_url, init) => {
    const model = JSON.parse(String(init?.body)).model;
    stalledModels.push(model);
    if (model === 'model-b') return ok();
    return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  }) as Fetch;
  assert.equal((await request()).response.model, 'model-b');
  assert.deepEqual(stalledModels, ['model-a', 'model-b']);
  delete process.env.NVIDIA_NIM_FIRST_TOKEN_TIMEOUT_S;

  setKeys('parallel-1', 'parallel-2');
  const parallel: string[] = [];
  const releases: Array<() => void> = [];
  globalThis.fetch = (async (_url, init) => { parallel.push(keyOf(init)); await new Promise<void>((resolve) => releases.push(resolve)); return ok(); }) as Fetch;
  const one = request();
  const two = request();
  assert.deepEqual(new Set(parallel), new Set(['parallel-1', 'parallel-2']));
  releases.forEach((release) => release());
  await Promise.all([one, two]);

  setKeys('duplicate', 'duplicate', '');
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response('', { status: 429 }); }) as Fetch;
  await assert.rejects(request());
  assert.equal(calls, 2); // One distinct key, tried once for each model.
  setKeys();
  await assert.rejects(request(), /No AI provider is configured/);

  setKeys('cancel');
  const controller = new AbortController();
  globalThis.fetch = (async (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))) as Fetch;
  const cancelled = request(controller.signal);
  controller.abort();
  await assert.rejects(cancelled, /cancelled/);

  setKeys('json-cancel');
  const jsonController = new AbortController();
  let jsonCalls = 0;
  globalThis.fetch = (async (_url, init) => {
    jsonCalls++;
    return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
  }) as Fetch;
  const jsonRequest = generateJsonSafe('easy', 'return JSON', 2, jsonController.signal);
  jsonController.abort();
  await assert.rejects(jsonRequest, /cancelled/);
  assert.equal(jsonCalls, 1, 'a cancelled request must not start more retries');

  setKeys('truncated');
  globalThis.fetch = (async () => makeStream(['data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n'])) as Fetch;
  await assert.rejects(request(), /did not finish normally/);

  // A reply that was cut off would be cut off on every key, so the second key is not spent on it.
  setKeys('cut-1', 'cut-2');
  process.env.NVIDIA_NIM_EASY_MODELS = 'model-a';
  let cut = 0;
  globalThis.fetch = (async () => { cut++; return makeStream(['data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}\n\ndata: [DONE]\n\n']); }) as Fetch;
  await assert.rejects(request(), /did not finish normally/);
  assert.equal(cut, 1, 'an unusable reply is not repeated on another key');

  // With one key, a retry waits for the key to be ready again instead of failing without asking.
  setKeys('flaky');
  let tries = 0;
  const answer = (text: string) => makeStream([`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`]);
  globalThis.fetch = (async () => (++tries === 1 ? new Response('', { status: 503 }) : answer('Here it is: [{"id":"q1"}] Thanks.'))) as Fetch;
  assert.deepEqual(await generateJsonSafe('easy', 'x'), [{ id: 'q1' }], 'a list in prose stays a list');
  assert.equal(tries, 2);
  assert.equal(extractJsonCandidate('See [note 1]: {"a":1}'), '{"a":1}', 'a bracket in prose is not a list');

  setKeys('secretive');
  globalThis.fetch = (async () => answer('Private CV words')) as Fetch;
  await assert.rejects(generateJsonSafe('easy', 'x', 0), (error: Error) => !/Private|CV words/.test(error.message));
  await cascadeTests();
  console.log('NVIDIA NIM routing and streaming tests passed');
}
main().finally(() => { globalThis.fetch = originalFetch; }).catch((error) => { console.error(error); process.exitCode = 1; });
