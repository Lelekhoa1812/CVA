import { AsyncLocalStorage } from 'node:async_hooks';
import { configuredFallbacks, normaliseBaseUrl, numberedKeys, type ConfiguredProvider, type ProviderId } from './ai-providers';

type ModelPreset = 'easy' | 'hard' | 'document';
type ContentRole = 'user' | 'assistant' | 'model' | string;
type InputPart = {
  text?: string;
  inlineData?: { data: string; mimeType: string; detail?: 'low' | 'high' | 'auto' | 'original' };
};
type GenerateContentPayload = {
  contents: Array<{ role: ContentRole; parts: InputPart[] }>;
  modelOverride?: string;
  previousResponseId?: string;
  tools?: Array<Record<string, unknown>>;
  extraInputItems?: Array<Record<string, unknown>>;
  reasoning?: Record<string, unknown>;
  signal?: AbortSignal;
  /** Try this provider before the others, so that two drafts asked for at once come from different models. */
  prefer?: ProviderId;
  /** How long the caller will wait. Decides how much time each provider may use before the next one gets its turn. */
  timeoutMs?: number;
  /** The part of that time one attempt may use while another provider waits. */
  attemptShare?: number;
};
type GenerateContentResult = { response: { text(): string; model: string; provider: ProviderId } };

type KeyState = { key: string; inFlight: number; disabledUntil: number; lastUsed: number };
type ModelKeyState = { cooldownUntil: number; failures: number };

// State is shared by requests within one server process. Serverless instances each have their
// own state, so a provider's rate limit remains the source of truth across instances.
const keyStates = new Map<string, KeyState>();
const modelKeyStates = new Map<string, ModelKeyState>();
/** A model that kept a caller waiting and then said nothing is slow on every key. It rests for minutes while other providers answer. */
const slowModels = new Map<string, { until: number; times: number }>();
const SLOW_AFTER_MS = 15_000;
let sequence = 0;
function getConfigValue(name: string): string | undefined {
  return process.env[name]?.trim();
}

function positiveInt(name: string, fallback: number): number {
  const value = Number.parseInt(getConfigValue(name) || '', 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function keyStatesFor(provider: ProviderId, keys: string[]): KeyState[] {
  // Duplicate values are one credential and must share their concurrency and cooldown state.
  return keys.map((key) => {
    const id = `${provider}\0${key}`;
    let state = keyStates.get(id);
    if (!state) {
      state = { key, inFlight: 0, disabledUntil: 0, lastUsed: -Math.random() };
      keyStates.set(id, state);
    }
    return state;
  });
}

function nimKeys(): string[] {
  return numberedKeys('NVIDIA_NIM_API_KEY');
}

// Safe to log: reports only the number of distinct, nonempty credentials.
export function getNvidiaNimKeyCount(): number {
  return nimKeys().length;
}

const DEFAULT_MODELS: Record<ModelPreset, string[]> = {
  easy: ['poolside/laguna-xs-2.1', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
  hard: ['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'qwen/qwen4-35b-a3b', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
  document: ['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'qwen/qwen4-35b-a3b', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
};

function modelList(preset: ModelPreset): string[] {
  const configured = getConfigValue(`NVIDIA_NIM_${preset.toUpperCase()}_MODELS`);
  return configured ? [...new Set(configured.split(',').map((model) => model.trim()).filter(Boolean))] : DEFAULT_MODELS[preset];
}

export function resolveModelName(preset: ModelPreset): string {
  return modelList(preset)[0];
}

export function resolveAutoApplySupervisorModelName(): string {
  return getConfigValue('NVIDIA_NIM_SUPERVISOR_MODEL') || resolveModelName('hard');
}

function mapRole(role: ContentRole): 'user' | 'assistant' | 'system' {
  if (role === 'assistant' || role === 'model') return 'assistant';
  return role === 'system' ? 'system' : 'user';
}

function mapMessages(payload: GenerateContentPayload) {
  if (payload.previousResponseId || payload.tools?.length || payload.extraInputItems?.length) {
    throw new Error('NVIDIA NIM chat completions requires conversation messages; Responses API state and tools are unsupported');
  }
  return payload.contents.map(({ role, parts }) => ({
    role: mapRole(role),
    content: parts.some((part) => part.inlineData)
      ? parts.map((part) => {
        if (!part.inlineData) return { type: 'text', text: part.text || '' };
        const { data, mimeType } = part.inlineData;
        if (!mimeType.startsWith('image/')) throw new Error(`NVIDIA NIM does not accept ${mimeType} as chat input`);
        return { type: 'image_url', image_url: { url: `data:${mimeType};base64,${data}` } };
      })
      : parts.map((part) => part.text || '').join('\n'),
  }));
}

const UNUSABLE_REPLY = 1;
/** A provider may ask for a day's wait; a key is tried again well before that, because the account may have been topped up. */
const MAX_RETRY_AFTER_MS = 15 * 60_000;

class ModelError extends Error {
  // status 0 means no usable HTTP answer: a timeout, a dropped connection or a broken stream. UNUSABLE_REPLY means the model did answer, but cut
  // off, filtered or empty: another key would give the same, so only another model is worth asking.
  constructor(message: string, readonly status: number, readonly retryAfterMs = 0) { super(message); }
}

function retryAfterMs(header: string | null): number {
  if (!header) return 0;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, seconds * 1000));
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.min(MAX_RETRY_AFTER_MS, Math.max(0, date - Date.now())) : 0;
}

// Motivation vs Logic:
// Motivation: a route is killed at its maxDuration, before the caller's own fallback can run, when the model calls inside it add up to more.
// Logic: a route wraps its work in withAiBudget(ms). Every model call inside, however deep, sees the same deadline and stops before it.
const aiDeadline = new AsyncLocalStorage<number>();
export function withAiBudget<T>(ms: number, task: () => Promise<T>): Promise<T> {
  const outer = aiDeadline.getStore() ?? Infinity;
  return aiDeadline.run(Math.min(outer, Date.now() + ms), task);
}
function budgetLeft(): number {
  return (aiDeadline.getStore() ?? Infinity) - Date.now();
}
/** Assumed patience of a caller that passes a signal but does not say how long it waits. */
const ASSUMED_SIGNAL_BUDGET_MS = 60_000;

const MAX_STREAM_CHARS = 400_000;
/** An event can include JSON-escaped text (up to six characters per code unit) plus provider metadata. */
const MAX_STREAM_EVENT_CHARS = MAX_STREAM_CHARS * 6 + 64_000;
const STREAM_DECODE_BYTES = 64 * 1024;

async function readStream(response: Response, controller: AbortController, resetIdle: () => void): Promise<string> {
  if (!response.body) throw new ModelError('The AI provider returned no streaming response', 0);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let finished = false;
  let finishReason = '';
  let started = false;
  const consume = (event: string) => {
    if (event.length > MAX_STREAM_EVENT_CHARS) throw new ModelError('The AI provider streaming event was too long', UNUSABLE_REPLY);
    const data = event.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
    if (!data) return;
    if (data.trim() === '[DONE]') { finished = true; return; }
    let chunk: { error?: unknown; choices?: Array<{ delta?: Record<string, unknown> & { content?: string | null }; finish_reason?: string | null }> };
    try { chunk = JSON.parse(data); } catch { throw new ModelError('The AI provider returned malformed streaming data', 0); }
    if (chunk.error) throw new ModelError('The AI provider reported a streaming error', 0);
    const choice = chunk.choices?.[0];
    // Reasoning counts as progress. An empty keep-alive does not, or a stuck stream could hold the request for minutes.
    if (choice?.finish_reason || Object.entries(choice?.delta ?? {}).some(([key, value]) => key !== 'role' && value)) resetIdle();
    const content = choice?.delta?.content;
    if (typeof content === 'string') {
      if (content.length > MAX_STREAM_CHARS - text.length) throw new ModelError('The AI provider response was too long', UNUSABLE_REPLY);
      text += content;
    }
    if (choice?.finish_reason) finishReason = choice.finish_reason;
  };
  const append = (fragment: string) => {
    const events = (buffer + fragment).split(/\r?\n\r?\n/);
    buffer = events.pop() || '';
    // The pending buffer can end with the first three characters of a CRLF separator.
    if (buffer.length > MAX_STREAM_EVENT_CHARS + 3) throw new ModelError('The AI provider streaming event was too long', UNUSABLE_REPLY);
    for (const event of events) consume(event);
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!started) { started = true; resetIdle(); }
      for (let offset = 0; offset < value.byteLength; offset += STREAM_DECODE_BYTES) {
        append(decoder.decode(value.subarray(offset, offset + STREAM_DECODE_BYTES), { stream: true }));
      }
    }
    append(decoder.decode());
    if (buffer) consume(buffer);
    if (!finished && !finishReason) throw new ModelError('The AI provider stream ended before completion', 0);
    if (finishReason && !['stop', 'end_turn', 'STOP'].includes(finishReason)) throw new ModelError(`The AI provider response did not finish normally (${finishReason})`, UNUSABLE_REPLY);
    // Some reasoning models put their thinking in the answer. It must never reach a letter, a CV or a JSON parser.
    const answer = text.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').replace(/^[\s\S]*<\/think(?:ing)?>/i, '').trim();
    if (!answer || /^<think(?:ing)?>/i.test(answer)) throw new ModelError('The AI provider returned an empty response', UNUSABLE_REPLY);
    return answer;
  } finally {
    controller.abort();
    reader.releaseLock();
  }
}

type Route = Omit<ConfiguredProvider, 'keys'> & { keys: KeyState[] };

function nimMaxTokens(model: string): number {
  const ceiling = model === 'poolside/laguna-xs-2.1' ? 16384
    : model === 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning' ? 65536
    : model === 'stepfun-ai/step-5-preview' ? 1048576
    : 32768;
  return Math.min(positiveInt('NVIDIA_NIM_MAX_TOKENS', 65536), ceiling);
}

function firstTokenSeconds(route: Route, model: string): number {
  if (route.id !== 'nvidia') return positiveInt('AI_FALLBACK_FIRST_TOKEN_TIMEOUT_S', route.firstTokenSeconds);
  return positiveInt('NVIDIA_NIM_FIRST_TOKEN_TIMEOUT_S', model === 'stepfun-ai/step-5-preview' ? 55 : 20);
}

async function requestModel(route: Route, model: string, state: KeyState, messages: ReturnType<typeof mapMessages>, deadline: number, firstTokenMs: number, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const total = setTimeout(() => controller.abort(), Math.max(1, deadline - Date.now()));
  let idle: ReturnType<typeof setTimeout>;
  const resetIdle = () => {
    clearTimeout(idle);
    idle = setTimeout(() => controller.abort(), positiveInt('NVIDIA_NIM_IDLE_TIMEOUT_S', 90) * 1000);
  };
  idle = setTimeout(() => controller.abort(), firstTokenMs);
  try {
    const response = await fetch(`${route.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${state.key}`, Accept: 'text/event-stream' },
      body: JSON.stringify({ model, messages, stream: true, max_tokens: route.id === 'nvidia' ? nimMaxTokens(model) : route.maxTokens }),
      signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ModelError(`${route.label} request failed (HTTP ${response.status})`, response.status, retryAfterMs(response.headers.get('retry-after')));
    }
    return await readStream(response, controller, resetIdle);
  } catch (error) {
    if (controller.signal.aborted && !(error instanceof ModelError)) throw new ModelError(`${route.label} request timed out or disconnected`, 0);
    if (error instanceof ModelError) throw error;
    throw new ModelError(`${route.label} network request failed`, 0);
  } finally {
    clearTimeout(total);
    clearTimeout(idle!);
    signal?.removeEventListener('abort', abort);
  }
}

/** Names, outcome and timing only: never a prompt, a reply or a key. */
function logCall(route: Route, model: string, outcome: string, startedAt: number) {
  if (process.env.AI_LOG === 'off') return;
  console.info(`[ai] provider=${route.id} model=${model} outcome=${outcome} ms=${Date.now() - startedAt}`);
}

/** Keys tried per fallback provider in one request: more would only spend its time. */
const KEYS_PER_FALLBACK = 2;

/** With another provider waiting, the part of the caller's time one attempt may use. A model can stream its reasoning for minutes without an answer. */
const ATTEMPT_SHARE = 0.55;

/** Tries one provider's models. Every model gets one key before any model gets a second, so one slow model cannot use up the time. */
async function tryRoute(route: Route, messages: ReturnType<typeof mapMessages>, startBy: number, deadline: number, hasBackup: boolean, totalMs: number, signal?: AbortSignal, share = ATTEMPT_SHARE): Promise<{ result?: GenerateContentResult; error?: unknown; rested?: boolean }> {
  let lastError: unknown;
  const tried = new Map(route.models.map((model) => [model, new Set<KeyState>()]));
  const skipped = new Set<string>(hasBackup ? route.models.filter((model) => (slowModels.get(`${route.id}\0${model}`)?.until ?? 0) > Date.now()) : []);
  const rested = skipped.size > 0;
  const rounds = route.id === 'nvidia' ? route.keys.length : Math.min(KEYS_PER_FALLBACK, route.keys.length);
  for (let round = 0; round < rounds; round++) {
    for (const model of route.models) {
      if (skipped.has(model)) continue;
      if (signal?.aborted) throw new Error('The AI request was cancelled');
      if (Date.now() >= startBy) return { error: lastError ?? new Error('The AI request timed out') };
      const now = Date.now();
      const triedForModel = tried.get(model)!;
      const eligible = route.keys.filter((state) => !triedForModel.has(state) && state.disabledUntil <= now && (modelKeyStates.get(`${route.id}\0${model}\0${state.key}`)?.cooldownUntil || 0) <= now);
      eligible.sort((a, b) => a.inFlight - b.inFlight || a.lastUsed - b.lastUsed);
      const state = eligible[0];
      if (!state) continue;
      triedForModel.add(state);
      state.inFlight += 1;
      state.lastUsed = ++sequence;
      const modelKey = `${route.id}\0${model}\0${state.key}`;
      try {
        const patience = firstTokenSeconds(route, model) * 1000;
        const text = await requestModel(route, model, state, messages, hasBackup ? Math.min(deadline, now + totalMs * share) : deadline, hasBackup ? Math.min(patience, Math.max(3_000, totalMs * 0.35)) : patience, signal);
        modelKeyStates.delete(modelKey);
        slowModels.delete(`${route.id}\0${model}`);
        logCall(route, model, 'ok', now);
        return { result: { response: { text: () => text, model, provider: route.id } } };
      } catch (error) {
        if (signal?.aborted) {
          logCall(route, model, 'stopped', now);
          throw new Error('The AI request was cancelled');
        }
        lastError = error;
        const failure = error instanceof ModelError ? error : new ModelError('The AI request failed', 0);
        logCall(route, model, failure.status === UNUSABLE_REPLY ? 'unusable_reply' : failure.status ? `http_${failure.status}` : 'no_answer', now);
        if (failure.status === 401 || failure.status === 402) {
          state.disabledUntil = Date.now() + Math.max(failure.retryAfterMs, 5 * 60_000);
        } else if (failure.status === 403 || failure.status === 404 || failure.status === 429 || failure.status === 0 || failure.status >= 500) {
          const previous = modelKeyStates.get(modelKey)?.failures || 0;
          // A refusal (no access, or no such model) does not mend itself in seconds, so that key and model rest for longer.
          const refused = failure.status === 403 || failure.status === 404;
          const delay = failure.retryAfterMs || (refused ? 10 * 60_000 : 0) || Math.min(60_000, (failure.status === 429 ? 10_000 : 3_000) * 2 ** Math.min(previous, 4));
          modelKeyStates.set(modelKey, { failures: previous + 1, cooldownUntil: Date.now() + delay });
          // A slow or broken model is slow on every key. With another provider waiting, move on instead of paying for the timeout again.
          if (hasBackup && (failure.status === 0 || failure.status >= 500)) skipped.add(model);
          if (failure.status === 0 && Date.now() - now >= SLOW_AFTER_MS) {
            const times = (slowModels.get(`${route.id}\0${model}`)?.times ?? 0) + 1;
            slowModels.set(`${route.id}\0${model}`, { times, until: Date.now() + Math.min(10, 2 ** times) * 60_000 });
          }
        } else {
          skipped.add(model);
        }
      } finally {
        state.inFlight -= 1;
      }
    }
  }
  return { error: lastError, rested };
}

async function createResponse(preset: ModelPreset, payload: GenerateContentPayload): Promise<GenerateContentResult> {
  const messages = mapMessages(payload);
  const hasImages = payload.contents.some((content) => content.parts.some((part) => part.inlineData?.mimeType.startsWith('image/')));
  const visionModels = (getConfigValue('NVIDIA_NIM_VISION_MODELS') || 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning').split(',').map((model) => model.trim()).filter(Boolean);
  const nimBase = normaliseBaseUrl(getConfigValue('NVIDIA_NIM_BASE_URL') || 'https://integrate.api.nvidia.com/v1');
  const routes: Route[] = [];
  if (nimKeys().length && nimBase) {
    routes.push({
      id: 'nvidia', label: 'NVIDIA NIM', baseUrl: nimBase, keys: keyStatesFor('nvidia', nimKeys()),
      models: payload.modelOverride ? [payload.modelOverride] : hasImages ? visionModels : modelList(preset), maxTokens: 0, firstTokenSeconds: 0,
    });
  }
  for (const provider of configuredFallbacks(hasImages)) routes.push({ ...provider, keys: keyStatesFor(provider.id, provider.keys) });
  const preferred = routes.findIndex((route) => route.id === payload.prefer);
  if (preferred > 0) routes.unshift(...routes.splice(preferred, 1));
  if (!routes.length) throw new Error('No AI provider is configured (set NVIDIA NIM API keys, NVIDIA_NIM_API_KEY_1 to _9, or a fallback provider)');

  const startedAt = Date.now();
  const totalMs = Math.min(positiveInt('NVIDIA_NIM_TIMEOUT_S', 240) * 1000, payload.timeoutMs ?? (payload.signal ? ASSUMED_SIGNAL_BUDGET_MS : Infinity), budgetLeft());
  if (totalMs <= 0) throw new Error('The AI request ran out of time');
  // A caller's signal still ends the request at its own time; this only decides how the time is shared between providers.
  const hardMs = Math.min(positiveInt('NVIDIA_NIM_TIMEOUT_S', 240) * 1000, payload.timeoutMs ?? Infinity, budgetLeft());
  const deadline = startedAt + hardMs;
  let lastError: unknown;
  let resting: Route | undefined;
  for (const [index, route] of routes.entries()) {
    const hasBackup = index < routes.length - 1;
    // NIM may start new attempts for the first third of the time only, which leaves room for the providers behind it.
    const startBy = hasBackup && route.id === 'nvidia' ? startedAt + totalMs / 3 : deadline;
    const { result, error, rested } = await tryRoute(route, messages, startBy, deadline, hasBackup, totalMs, payload.signal, payload.attemptShare);
    if (result) return result;
    if (rested) resting ??= route;
    lastError = error ?? lastError;
    if (Date.now() >= deadline) break;
  }
  // Nobody else could answer either, so a model that was resting gets the time that is left.
  if (resting && deadline - Date.now() > 5_000) {
    const { result, error } = await tryRoute(resting, messages, deadline, deadline, false, totalMs, payload.signal);
    if (result) return result;
    lastError = error ?? lastError;
  }
  throw lastError || new Error('Every configured AI provider is temporarily unavailable. Try again in a minute.');
}

export function getModel(preset: ModelPreset) {
  return { generateContent: (payload: GenerateContentPayload) => createResponse(preset, payload) };
}

export function getAutoApplySupervisorModel() {
  return { generateContent: (payload: GenerateContentPayload) => createResponse('hard', {
    ...payload,
    modelOverride: payload.modelOverride || (payload.contents.some((content) => content.parts.some((part) => part.inlineData?.mimeType.startsWith('image/'))) ? undefined : getConfigValue('NVIDIA_NIM_SUPERVISOR_MODEL')) || undefined,
  }) };
}

// Motivation vs Logic:
// Motivation: each model call has its own 240 s deadline and the loop below retried up to three times, so a slow provider could hold a
// request for 720 s against a 300 s function limit, and a caller with no signal could not stop it.
// Logic: one total deadline covers every attempt (NVIDIA_NIM_JSON_TOTAL_S, default 200 s). A retry starts only when enough time is left.
const MIN_RETRY_WINDOW_MS = 20_000;
const FAULT_REST_MS = 3_100;

export function extractJsonCandidate(text: string): string {
  const trimmed = text.trim();
  try {
    JSON.parse(trimmed);
    return trimmed;
  } catch {
    // fall through to fenced and bracketed extraction
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      JSON.parse(fenced[1]);
      return fenced[1];
    } catch {
      // keep looking
    }
  }
  // A list wrapped in prose is taken whole. Reading from its first brace would turn a list of one into that one item.
  const list = trimmed.indexOf('[');
  const listEnd = trimmed.lastIndexOf(']');
  if (list >= 0 && listEnd > list && (trimmed.indexOf('{') < 0 || list < trimmed.indexOf('{'))) {
    try {
      JSON.parse(trimmed.slice(list, listEnd + 1));
      return trimmed.slice(list, listEnd + 1);
    } catch {
      // the bracket was part of the prose
    }
  }
  const jsonStart = trimmed.indexOf('{');
  const jsonEnd = trimmed.lastIndexOf('}');
  return jsonStart >= 0 && jsonEnd > jsonStart ? trimmed.slice(jsonStart, jsonEnd + 1) : trimmed;
}

export async function generateJsonSafe(preset: ModelPreset, prompt: string, maxRetries = 2, signal?: AbortSignal, timeoutMs?: number) {
  const model = getModel(preset);
  const totalMs = Math.min(positiveInt('NVIDIA_NIM_JSON_TOTAL_S', 200) * 1000, timeoutMs ?? Infinity, budgetLeft());
  const startedAt = Date.now();
  let lastErr: unknown = null;
  for (let i = 0; i <= maxRetries; i++) {
    const remaining = totalMs - (Date.now() - startedAt);
    if (i > 0 && remaining < MIN_RETRY_WINDOW_MS) break;
    if (signal?.aborted) throw lastErr ?? new Error('The AI request was cancelled');
    const attemptSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, remaining))]) : AbortSignal.timeout(Math.max(1, remaining));
    try {
      const result = await model.generateContent({ contents: [{ role: 'user', parts: [{ text: prompt }] }], signal: attemptSignal, timeoutMs: signal && !timeoutMs ? undefined : Math.max(1, remaining) });
      const candidate = extractJsonCandidate(result.response.text());
      try {
        return JSON.parse(candidate);
      } catch {
        // The parser quotes the text it choked on, which can be from someone's CV, so its message is not passed on.
        throw new SyntaxError('The AI reply was not valid JSON');
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      lastErr = error;
      // After a provider fault every key is resting for a few seconds, so an immediate retry would fail without asking anyone.
      const rest = FAULT_REST_MS * 2 ** i;
      if (!(error instanceof SyntaxError) && i < maxRetries && totalMs - (Date.now() - startedAt) > rest + MIN_RETRY_WINDOW_MS) await new Promise((resolve) => setTimeout(resolve, rest));
    }
  }
  throw lastErr ?? new Error('Failed to parse JSON');
}
