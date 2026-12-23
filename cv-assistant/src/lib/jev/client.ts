import { createHash } from "node:crypto";
import { z } from "zod";

// Motivation vs Logic:
// Motivation: a few decisions in CVA pick one of a small fixed set of outcomes (is this form question a personal declaration, what level is this
// job, is this listing still open) and were made by brittle regexes or free-form model text.
// Logic: a typed client for the FreeRouter Decisions endpoint (POST {base}/v1/decisions, OpenAI Decisions shape, Jev model). It never throws: every
// failure returns { ok: false, reason } so the caller keeps its deterministic rule. It has a timeout, a retry limit, strict validation of the reply
// against the questions that were asked, a circuit breaker, an hourly budget (the gateway allows 100 Jev calls a day per key) and a result cache.
// Contract source: free-router docs/API_CONTRACTS.md "Jev native and OpenAI Decisions" and src/lib/jev.ts.

export type JevChoice = { value: string; description: string };
export type JevChoiceQuestion = { name: string; instructions: string; choices: JevChoice[] };

export type JevChoiceAnswer = {
  name: string;
  /** Chosen value, or null when Jev refused to answer this question. */
  choice: string | null;
  confidence: number;
  probabilities: Record<string, number>;
};

export type JevFailure = "disabled" | "circuit_open" | "budget" | "timeout" | "rate_limited" | "auth" | "http_error" | "network" | "invalid_response";
export type JevOutcome = { ok: true; answers: JevChoiceAnswer[]; model: string; cached: boolean } | { ok: false; reason: JevFailure };

export type JevConfig = {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  maxInputChars: number;
  hourlyBudget: number;
  /** The gateway allows 100 Jev calls a day per key; this keeps CVA under it so one feature cannot starve the others. */
  dailyBudget: number;
  /** JEV_SEND_PROFILE: a second, separate switch. Off means no call may carry CV or profile text, whatever JEV_ENABLED says. */
  sendProfile: boolean;
};

const ALLOWED_MODELS = new Set(["jev/jev-latest", "jev/jev-preview", "jev-latest", "jev-preview"]);

function intFromEnv(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseInt(process.env[name] || "", 10);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

/** Reads the environment on every call so tests and deployments can change it without a restart. */
export function readJevConfig(env: NodeJS.ProcessEnv = process.env): JevConfig {
  const flag = (env.JEV_ENABLED || "").trim().toLowerCase();
  const apiKey = (env.FREEROUTER_API_KEY || "").trim();
  let baseUrl = (env.FREEROUTER_BASE_URL || "").trim().replace(/\/+$/, "");
  if (baseUrl && !/\/v1$/.test(baseUrl)) baseUrl += "/v1";
  let urlOk = false;
  try {
    const url = new URL(baseUrl);
    urlOk = url.protocol === "https:" || (url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1"));
  } catch {
    urlOk = false;
  }
  const requestedModel = (env.JEV_MODEL || "jev/jev-latest").trim();
  const on = (value: string | undefined) => ["true", "1", "on"].includes((value || "").trim().toLowerCase());
  const enabled = (flag === "true" || flag === "1" || flag === "on") && Boolean(apiKey) && urlOk;
  return {
    enabled,
    sendProfile: enabled && on(env.JEV_SEND_PROFILE),
    dailyBudget: intFromEnv("JEV_DAILY_BUDGET", 90, 1, 100_000),
    baseUrl,
    apiKey,
    model: ALLOWED_MODELS.has(requestedModel) ? requestedModel : "jev/jev-latest",
    timeoutMs: intFromEnv("JEV_TIMEOUT_MS", 8000, 500, 30_000),
    maxRetries: intFromEnv("JEV_MAX_RETRIES", 1, 0, 2),
    maxInputChars: intFromEnv("JEV_MAX_INPUT_CHARS", 6000, 200, 20_000),
    hourlyBudget: intFromEnv("JEV_HOURLY_BUDGET", 40, 1, 1000),
  };
}

export function isJevEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readJevConfig(env).enabled;
}

/** True only when both JEV_ENABLED and JEV_SEND_PROFILE are on: the gate for every call that carries CV or profile text. */
export function isJevProfileEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readJevConfig(env).sendProfile;
}

// ---- reply validation -------------------------------------------------------------------------------------------------------------------

const answerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("refusal"), name: z.string().nullable().optional() }),
  z.object({
    type: z.literal("choice"),
    name: z.string().nullable().optional(),
    choice: z.union([z.string(), z.boolean()]),
    confidence: z.number().min(0).max(1),
    probabilities: z.array(z.object({ value: z.union([z.string(), z.boolean()]), probability: z.number().min(0).max(1) })).min(1),
  }),
]);

const replySchema = z.object({
  model: z.string().optional(),
  answers: z.array(answerSchema),
  usage: z.unknown().optional(),
});

/** Validates a decisions reply against the questions that were asked. Returns null for anything that does not match exactly. */
export function parseChoiceReply(reply: unknown, questions: JevChoiceQuestion[]): { answers: JevChoiceAnswer[]; model: string } | null {
  const parsed = replySchema.safeParse(reply);
  if (!parsed.success || parsed.data.answers.length !== questions.length) return null;
  const answers: JevChoiceAnswer[] = [];
  for (const [index, question] of questions.entries()) {
    const answer = parsed.data.answers[index];
    const allowed = new Set(question.choices.map((choice) => choice.value));
    if (answer.type === "refusal") {
      answers.push({ name: question.name, choice: null, confidence: 0, probabilities: {} });
      continue;
    }
    if (typeof answer.choice !== "string" || !allowed.has(answer.choice)) return null;
    const probabilities: Record<string, number> = {};
    let total = 0;
    for (const entry of answer.probabilities) {
      if (typeof entry.value !== "string" || !allowed.has(entry.value)) return null;
      probabilities[entry.value] = entry.probability;
      total += entry.probability;
    }
    if (Math.abs(total - 1) > 0.05) return null;
    answers.push({ name: question.name, choice: answer.choice, confidence: answer.confidence, probabilities });
  }
  return { answers, model: parsed.data.model || "jev" };
}

// ---- state: breaker, budget, cache ------------------------------------------------------------------------------------------------------

type State = { failures: number; openUntil: number; windowStart: number; calls: number; dayStart: number; dayCalls: number; cache: Map<string, { at: number; value: { answers: JevChoiceAnswer[]; model: string } }>; stats: Record<string, number> };
const state: State = { failures: 0, openUntil: 0, windowStart: 0, calls: 0, dayStart: 0, dayCalls: 0, cache: new Map(), stats: {} };
const BREAKER_THRESHOLD = 3;
const BREAKER_OPEN_MS = 60_000;
const CACHE_TTL_MS = 60 * 60_000;
const CACHE_MAX = 500;

function bump(key: string) {
  state.stats[key] = (state.stats[key] || 0) + 1;
}

/** Counts by outcome only. It never holds request text. */
export function getJevStats(): Record<string, number> {
  return { ...state.stats };
}

export function resetJevState() {
  state.failures = 0;
  state.openUntil = 0;
  state.windowStart = 0;
  state.calls = 0;
  state.dayStart = 0;
  state.dayCalls = 0;
  state.cache.clear();
  state.stats = {};
}

function cacheKey(config: JevConfig, input: string, questions: JevChoiceQuestion[]) {
  return createHash("sha256").update(JSON.stringify([config.model, input, questions])).digest("hex");
}

// ---- the call -----------------------------------------------------------------------------------------------------------------------------

export type DecideOptions = {
  config?: JevConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  signal?: AbortSignal;
  /** The decision's name, used only for counters and the one-line log. Never put request text in it. */
  label?: string;
};

/** One line per call: the decision name, the outcome and how many questions. Never request text, never answers. */
function logDecision(label: string | undefined, outcome: string, questionCount: number) {
  if (!label) return;
  bump(`decision:${label}:${outcome}`);
  if (process.env.JEV_LOG === "0") return;
  console.info(`[jev] decision=${label} outcome=${outcome} questions=${questionCount}`);
}

/**
 * Asks Jev a batch of choice questions about one piece of evidence. `input` is truncated to maxInputChars. Never throws.
 * Callers must keep a deterministic fallback for every { ok: false } result.
 */
export async function decideChoices(input: string, questions: JevChoiceQuestion[], options: DecideOptions = {}): Promise<JevOutcome> {
  const config = options.config ?? readJevConfig();
  const now = options.now ?? Date.now;
  const fail = (reason: JevFailure): JevOutcome => {
    bump(reason);
    logDecision(options.label, reason, questions.length);
    return { ok: false, reason };
  };
  if (!config.enabled) return { ok: false, reason: "disabled" };
  if (!questions.length || questions.length > 40 || questions.some((q) => q.choices.length < 2 || q.choices.length > 20)) return fail("invalid_response");

  const evidence = input.slice(0, config.maxInputChars);
  const key = cacheKey(config, evidence, questions);
  const hit = state.cache.get(key);
  if (hit && now() - hit.at < CACHE_TTL_MS) {
    bump("cache_hit");
    logDecision(options.label, "cached", questions.length);
    return { ok: true, answers: hit.value.answers, model: hit.value.model, cached: true };
  }

  if (now() < state.openUntil) return fail("circuit_open");
  if (now() - state.windowStart > 3_600_000) {
    state.windowStart = now();
    state.calls = 0;
  }
  if (now() - state.dayStart > 86_400_000) {
    state.dayStart = now();
    state.dayCalls = 0;
  }
  if (state.calls >= config.hourlyBudget || state.dayCalls >= config.dailyBudget) return fail("budget");

  const body = JSON.stringify({
    model: config.model,
    input: evidence,
    questions: questions.map((question) => ({
      type: "choice",
      name: question.name,
      instructions: question.instructions,
      choices: question.choices.map((choice) => ({ value: choice.value, description: choice.description })),
    })),
  });
  const doFetch = options.fetchImpl ?? fetch;
  let last: JevFailure = "network";
  for (let attempt = 0; attempt <= config.maxRetries; attempt++) {
    // Each request counts, because the gateway counts requests, not decisions.
    if (attempt && (state.calls >= config.hourlyBudget || state.dayCalls >= config.dailyBudget)) break;
    state.calls += 1;
    state.dayCalls += 1;
    const timeout = AbortSignal.timeout(config.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    try {
      const response = await doFetch(`${config.baseUrl}/decisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
        body,
        signal,
        cache: "no-store",
      });
      if (response.status === 429) {
        await response.body?.cancel().catch(() => undefined);
        last = "rate_limited";
        break; // the allowance is spent; retrying only burns more of it
      }
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel().catch(() => undefined);
        last = "auth";
        break;
      }
      if (response.status >= 400 && response.status < 500) {
        await response.body?.cancel().catch(() => undefined);
        last = "http_error";
        break;
      }
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        last = "http_error";
        continue; // 5xx: one more try if the retry limit allows
      }
      let reply: unknown;
      try {
        reply = await response.json();
      } catch {
        last = "invalid_response";
        continue;
      }
      const parsed = parseChoiceReply(reply, questions);
      if (!parsed) {
        last = "invalid_response";
        break; // a malformed reply will not improve on a retry
      }
      state.failures = 0;
      state.cache.set(key, { at: now(), value: parsed });
      if (state.cache.size > CACHE_MAX) state.cache.delete(state.cache.keys().next().value as string);
      bump("ok");
      logDecision(options.label, "ok", questions.length);
      return { ok: true, answers: parsed.answers, model: parsed.model, cached: false };
    } catch (error) {
      if (options.signal?.aborted) return fail("network");
      last = timeout.aborted || (error as { name?: string })?.name === "TimeoutError" ? "timeout" : "network";
    }
  }
  state.failures += 1;
  if (state.failures >= BREAKER_THRESHOLD) {
    state.openUntil = now() + BREAKER_OPEN_MS;
    state.failures = 0;
  }
  return fail(last);
}

/** Convenience for the common case of one question. */
export async function decideChoice(input: string, question: JevChoiceQuestion, options: DecideOptions = {}): Promise<{ ok: true; answer: JevChoiceAnswer } | { ok: false; reason: JevFailure }> {
  const outcome = await decideChoices(input, [question], options);
  return outcome.ok ? { ok: true, answer: outcome.answers[0] } : outcome;
}
