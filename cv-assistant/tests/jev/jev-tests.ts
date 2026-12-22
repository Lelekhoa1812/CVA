// Jev client and decision tests. Every network call here goes to MOCK_FETCH implementations defined in this file, never to a real gateway:
// no FreeRouter key is configured for CVA, so nothing in this suite proves live Jev behaviour. It proves the request shape against the
// FreeRouter contract (docs/API_CONTRACTS.md "Jev native and OpenAI Decisions"), reply validation, the fallbacks and the guard rails.
import assert from "node:assert/strict";
import { decideChoice, decideChoices, getJevStats, isJevEnabled, parseChoiceReply, readJevConfig, resetJevState, type JevChoiceQuestion, type JevConfig } from "../../src/lib/jev/client";
import { findPersonalDeclarations, resolveJobLevels, reviewFinalPage, reviewLiveness } from "../../src/lib/jev/decisions";
import { finalizeGeneratedAnswer, isPersonalDeclarationQuestion, buildQuestion } from "../../src/lib/auto-apply/questions";
import { runSuite } from "../security/harness";

const ENABLED: JevConfig = { enabled: true, baseUrl: "https://gateway.example.test/v1", apiKey: "sk-fr-test-not-real", model: "jev/jev-latest", timeoutMs: 1500, maxRetries: 1, maxInputChars: 6000, hourlyBudget: 40, dailyBudget: 90, sendProfile: false };

const Q: JevChoiceQuestion = { name: "kind", instructions: "Pick one.", choices: [{ value: "a", description: "A" }, { value: "b", description: "B" }] };

function reply(choice: string, pa: number, confidence = 0.9, extra: Record<string, unknown> = {}) {
  return { model: "jev/jev-latest", answers: [{ type: "choice", name: "kind", choice, probabilities: [{ value: "a", probability: pa }, { value: "b", probability: 1 - pa }], confidence }], usage: { input_tokens: 10, output_tokens: 1, total_tokens: 11 }, ...extra };
}

type Call = { url: string; init: RequestInit };
function mockFetch(handler: (call: Call, n: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return handler({ url: String(url), init: init ?? {} }, calls.length);
  }) as typeof fetch;
  return { calls, fetchImpl };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

runSuite("jev", [
  {
    name: "before Submit: a confident account or payment page stops the press; doubt, an application page or an outage does not",
    run: async () => {
      const kinds = ["send_application", "create_account", "payment", "subscribe", "other"];
      const ask = async (choice: string, p: number, status = 200) => {
        resetJevState();
        const rest = (1 - p) / (kinds.length - 1);
        const m = mockFetch(() => json({ model: "jev/jev-latest", answers: [{ type: "choice", name: "page_kind", choice, probabilities: kinds.map((value) => ({ value, probability: value === choice ? p : rest })), confidence: p }], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }, status));
        return reviewFinalPage({ title: "Careers", button: "Submit", labels: ["Email"] }, { config: { ...ENABLED, maxRetries: 0 }, fetchImpl: m.fetchImpl });
      };
      assert.match(String(await ask("create_account", 0.95)), /account/);
      assert.match(String(await ask("payment", 0.95)), /payment/);
      assert.equal(await ask("create_account", 0.6), null);
      assert.equal(await ask("send_application", 0.99), null);
      assert.equal(await ask("payment", 0.95, 503), null);
    },
  },
  {
    name: "config: disabled unless flag, key and a safe base URL are all present",
    run: () => {
      assert.equal(isJevEnabled({} as NodeJS.ProcessEnv), false);
      assert.equal(isJevEnabled({ JEV_ENABLED: "true" } as NodeJS.ProcessEnv), false);
      assert.equal(isJevEnabled({ JEV_ENABLED: "true", FREEROUTER_API_KEY: "k" } as NodeJS.ProcessEnv), false);
      assert.equal(isJevEnabled({ JEV_ENABLED: "true", FREEROUTER_API_KEY: "k", FREEROUTER_BASE_URL: "http://evil.example.com" } as NodeJS.ProcessEnv), false);
      assert.equal(isJevEnabled({ FREEROUTER_API_KEY: "k", FREEROUTER_BASE_URL: "https://x.example.com" } as NodeJS.ProcessEnv), false);
      const ok = readJevConfig({ JEV_ENABLED: "true", FREEROUTER_API_KEY: "k", FREEROUTER_BASE_URL: "https://x.example.com/", JEV_MODEL: "gpt-evil" } as NodeJS.ProcessEnv);
      assert.equal(ok.enabled, true);
      assert.equal(ok.baseUrl, "https://x.example.com/v1");
      assert.equal(ok.model, "jev/jev-latest");
      assert.equal(readJevConfig({ JEV_ENABLED: "1", FREEROUTER_API_KEY: "k", FREEROUTER_BASE_URL: "http://localhost:3000" } as NodeJS.ProcessEnv).enabled, true);
    },
  },
  {
    name: "request matches the FreeRouter Decisions contract (MOCK fetch)",
    run: async () => {
      resetJevState();
      const m = mockFetch(() => json(reply("a", 0.8)));
      const out = await decideChoice("evidence text", Q, { config: ENABLED, fetchImpl: m.fetchImpl });
      assert.ok(out.ok);
      assert.equal(m.calls.length, 1);
      assert.equal(m.calls[0].url, "https://gateway.example.test/v1/decisions");
      const headers = m.calls[0].init.headers as Record<string, string>;
      assert.equal(headers.Authorization, "Bearer sk-fr-test-not-real");
      const body = JSON.parse(String(m.calls[0].init.body));
      assert.deepEqual(Object.keys(body).sort(), ["input", "model", "questions"]);
      assert.equal(body.model, "jev/jev-latest");
      assert.equal(body.input, "evidence text");
      assert.equal(body.questions[0].type, "choice");
      assert.deepEqual(body.questions[0].choices, [{ value: "a", description: "A" }, { value: "b", description: "B" }]);
      assert.equal("stream" in body, false);
      if (out.ok) assert.equal(out.answer.choice, "a");
    },
  },
  {
    name: "input is truncated to the configured limit before sending",
    run: async () => {
      resetJevState();
      const m = mockFetch(() => json(reply("a", 0.7)));
      await decideChoice("x".repeat(50_000), Q, { config: { ...ENABLED, maxInputChars: 500 }, fetchImpl: m.fetchImpl });
      assert.equal(JSON.parse(String(m.calls[0].init.body)).input.length, 500);
    },
  },
  {
    name: "disabled config makes no network call and reports disabled",
    run: async () => {
      resetJevState();
      const m = mockFetch(() => json(reply("a", 0.8)));
      const out = await decideChoice("e", Q, { config: { ...ENABLED, enabled: false }, fetchImpl: m.fetchImpl });
      assert.deepEqual(out, { ok: false, reason: "disabled" });
      assert.equal(m.calls.length, 0);
    },
  },
  {
    name: "reply validation rejects unknown choices, bad probabilities, wrong counts and wrong shapes",
    run: () => {
      assert.ok(parseChoiceReply(reply("a", 0.6), [Q]));
      assert.equal(parseChoiceReply(reply("zzz", 0.6), [Q]), null);
      assert.equal(parseChoiceReply(reply("a", 0.6, 1.5), [Q]), null);
      assert.equal(parseChoiceReply({ ...reply("a", 0.6), answers: [] }, [Q]), null);
      assert.equal(parseChoiceReply({ answers: [{ type: "score", score: 1 }] }, [Q]), null);
      assert.equal(parseChoiceReply({ answers: [{ type: "choice", choice: "a", confidence: 0.5, probabilities: [{ value: "a", probability: 0.2 }] }] }, [Q]), null);
      assert.equal(parseChoiceReply("nope", [Q]), null);
      const refused = parseChoiceReply({ answers: [{ type: "refusal", name: "kind" }] }, [Q]);
      assert.equal(refused?.answers[0].choice, null);
    },
  },
  {
    name: "5xx is retried once then falls back; 429 and 401 are not retried",
    run: async () => {
      resetJevState();
      const five = mockFetch(() => json({ error: { message: "down" } }, 503));
      assert.deepEqual(await decideChoice("e", Q, { config: ENABLED, fetchImpl: five.fetchImpl }), { ok: false, reason: "http_error" });
      assert.equal(five.calls.length, 2);
      resetJevState();
      const limited = mockFetch(() => json({ error: { code: "rate_limit_exceeded" } }, 429));
      assert.deepEqual(await decideChoice("e", Q, { config: ENABLED, fetchImpl: limited.fetchImpl }), { ok: false, reason: "rate_limited" });
      assert.equal(limited.calls.length, 1);
      resetJevState();
      const auth = mockFetch(() => json({ error: {} }, 401));
      assert.deepEqual(await decideChoice("e", Q, { config: ENABLED, fetchImpl: auth.fetchImpl }), { ok: false, reason: "auth" });
      assert.equal(auth.calls.length, 1);
    },
  },
  {
    name: "a hung gateway times out, and a malformed reply is invalid_response without retry",
    run: async () => {
      resetJevState();
      const hung = mockFetch((_c) => new Promise<Response>((_res, rej) => setTimeout(() => rej(Object.assign(new Error("t"), { name: "TimeoutError" })), 50)));
      const t0 = Date.now();
      const out = await decideChoice("e", Q, { config: { ...ENABLED, timeoutMs: 500, maxRetries: 0 }, fetchImpl: hung.fetchImpl });
      assert.deepEqual(out, { ok: false, reason: "timeout" });
      assert.ok(Date.now() - t0 < 3000);
      resetJevState();
      const bad = mockFetch(() => json({ answers: [{ type: "choice", choice: "not-offered", confidence: 0.9, probabilities: [{ value: "a", probability: 1 }] }] }));
      assert.deepEqual(await decideChoice("e", Q, { config: ENABLED, fetchImpl: bad.fetchImpl }), { ok: false, reason: "invalid_response" });
      assert.equal(bad.calls.length, 1);
    },
  },
  {
    name: "circuit opens after repeated failures, budget caps calls, identical requests are cached",
    run: async () => {
      resetJevState();
      let clock = 1_000_000;
      const down = mockFetch(() => json({}, 500));
      const cfg = { ...ENABLED, maxRetries: 0 };
      for (let i = 0; i < 3; i++) await decideChoice(`e${i}`, Q, { config: cfg, fetchImpl: down.fetchImpl, now: () => clock });
      assert.equal(down.calls.length, 3);
      assert.deepEqual(await decideChoice("e9", Q, { config: cfg, fetchImpl: down.fetchImpl, now: () => clock }), { ok: false, reason: "circuit_open" });
      assert.equal(down.calls.length, 3);
      clock += 61_000;
      const up = mockFetch(() => json(reply("b", 0.2)));
      assert.ok((await decideChoice("again", Q, { config: cfg, fetchImpl: up.fetchImpl, now: () => clock })).ok);
      const second = await decideChoice("again", Q, { config: cfg, fetchImpl: up.fetchImpl, now: () => clock });
      assert.ok(second.ok);
      assert.equal(up.calls.length, 1, "second identical request must come from the cache");
      resetJevState();
      const budgeted = mockFetch(() => json(reply("a", 0.9)));
      const tiny = { ...ENABLED, hourlyBudget: 2 };
      await decideChoice("1", Q, { config: tiny, fetchImpl: budgeted.fetchImpl });
      await decideChoice("2", Q, { config: tiny, fetchImpl: budgeted.fetchImpl });
      assert.deepEqual(await decideChoice("3", Q, { config: tiny, fetchImpl: budgeted.fetchImpl }), { ok: false, reason: "budget" });
      assert.equal(budgeted.calls.length, 2);
      assert.ok(getJevStats().budget >= 1);
    },
  },
  {
    name: "batch: one request carries every question and answers stay in order",
    run: async () => {
      resetJevState();
      const qs: JevChoiceQuestion[] = [{ ...Q, name: "q0" }, { ...Q, name: "q1" }];
      const m = mockFetch(() => json({ model: "jev/jev-latest", answers: [
        { type: "choice", choice: "a", confidence: 0.9, probabilities: [{ value: "a", probability: 0.9 }, { value: "b", probability: 0.1 }] },
        { type: "choice", choice: "b", confidence: 0.8, probabilities: [{ value: "a", probability: 0.3 }, { value: "b", probability: 0.7 }] },
      ] }));
      const out = await decideChoices("e", qs, { config: ENABLED, fetchImpl: m.fetchImpl });
      assert.ok(out.ok && out.answers.map((a) => a.choice).join() === "a,b" && m.calls.length === 1);
    },
  },
  {
    name: "personal declarations: the rule catches known wording, Jev only adds, and Jev off changes nothing",
    run: async () => {
      for (const label of ["Do you hold a current NV1 security clearance?", "Do you have a valid driver's licence?", "Have you ever been convicted of a criminal offence?", "Do you have a Working with Children Check?", "What is your date of birth?"]) {
        assert.equal(isPersonalDeclarationQuestion(label), true, label);
      }
      for (const label of ["How many years of Python experience do you have?", "Why do you want to work here?", "Which tools have you used?"]) assert.equal(isPersonalDeclarationQuestion(label), false, label);
      const answer = finalizeGeneratedAnswer(buildQuestion({ id: "q1", fieldName: "q1", label: "Do you have a police check?", type: "text", required: true, options: [] }), "", 0, "x");
      assert.equal(answer.needsInput, true);

      resetJevState();
      const off = await findPersonalDeclarations([{ id: "a", label: "Are you willing to undergo ongoing health monitoring?" }], { config: { ...ENABLED, enabled: false } });
      assert.equal(off.ids.size, 0);
      assert.equal(off.source, "rules");

      resetJevState();
      const m = mockFetch((_c) => json({ model: "jev/jev-latest", answers: [
        { type: "choice", choice: "personal_declaration", confidence: 0.9, probabilities: [{ value: "personal_declaration", probability: 0.85 }, { value: "profile_fact", probability: 0.05 }, { value: "open_text", probability: 0.05 }, { value: "other", probability: 0.05 }] },
        { type: "choice", choice: "personal_declaration", confidence: 0.5, probabilities: [{ value: "personal_declaration", probability: 0.4 }, { value: "profile_fact", probability: 0.3 }, { value: "open_text", probability: 0.2 }, { value: "other", probability: 0.1 }] },
      ] }));
      const on = await findPersonalDeclarations([{ id: "a", label: "Are you willing to undergo ongoing health monitoring?" }, { id: "b", label: "Tell us about your tooling" }], { config: ENABLED, fetchImpl: m.fetchImpl });
      assert.deepEqual([...on.ids], ["a"], "below-threshold probability must not escalate");
      const sent = JSON.parse(String(m.calls[0].init.body));
      assert.ok(!JSON.stringify(sent).toLowerCase().includes("resume"), "no CV content is sent");
    },
  },
  {
    name: "job level: rules first, Jev only for ambiguous titles, low confidence and failure keep the rule",
    run: async () => {
      resetJevState();
      const none = mockFetch(() => json({}, 500));
      const plain = await resolveJobLevels(["Senior Software Engineer"], { config: ENABLED, fetchImpl: none.fetchImpl });
      assert.equal(plain.get("Senior Software Engineer")?.level, "senior");
      assert.equal(none.calls.length, 0, "an unambiguous title must not call Jev");

      const levels = ["intern", "junior", "mid", "senior", "lead", "director", "executive", "none"];
      const answer = (choice: string, p: number) => ({ type: "choice", choice, confidence: 0.9, probabilities: levels.map((l) => ({ value: l, probability: l === choice ? p : (1 - p) / 7 })) });
      const m = mockFetch(() => json({ model: "jev/jev-latest", answers: [answer("mid", 0.88), answer("senior", 0.5)] }));
      const out = await resolveJobLevels(["Account Manager", "Staff Nurse"], { config: ENABLED, fetchImpl: m.fetchImpl });
      assert.deepEqual(out.get("Account Manager"), { level: "mid", source: "jev" });
      assert.equal(out.get("Staff Nurse")?.source, "rules", "below 0.7 keeps the rule");
      assert.equal(out.get("Staff Nurse")?.level, "lead");

      resetJevState();
      const down = mockFetch(() => json({}, 503));
      const fallback = await resolveJobLevels(["Account Manager"], { config: { ...ENABLED, maxRetries: 0 }, fetchImpl: down.fetchImpl });
      assert.deepEqual(fallback.get("Account Manager"), { level: "lead", source: "rules" });
    },
  },
  {
    name: "liveness: Jev never marks active, never overrides 404/410, can soften expired and confirm clear closure",
    run: async () => {
      const page = "Senior engineer role. ".repeat(30);
      const choose = (choice: string, p: number) => json({ model: "jev/jev-latest", answers: [{ type: "choice", choice, confidence: 0.9, probabilities: ["open", "closed", "unclear"].map((v) => ({ value: v, probability: v === choice ? p : (1 - p) / 2 })) }] });
      resetJevState();
      let m = mockFetch(() => choose("open", 0.95));
      assert.equal((await reviewLiveness({ liveStatus: "active", reason: "r" }, page, { config: ENABLED, fetchImpl: m.fetchImpl })).liveStatus, "active");
      assert.equal(m.calls.length, 0);
      assert.equal((await reviewLiveness({ liveStatus: "expired", reason: "r" }, page, { config: ENABLED, fetchImpl: m.fetchImpl, statusCode: 404 })).liveStatus, "expired");
      assert.equal(m.calls.length, 0);
      const softened = await reviewLiveness({ liveStatus: "expired", reason: "r" }, page, { config: ENABLED, fetchImpl: m.fetchImpl });
      assert.deepEqual([softened.liveStatus, softened.source], ["uncertain", "jev"]);
      resetJevState();
      m = mockFetch(() => choose("open", 0.7));
      assert.equal((await reviewLiveness({ liveStatus: "expired", reason: "r" }, page, { config: ENABLED, fetchImpl: m.fetchImpl })).liveStatus, "expired", "weak open does not soften");
      resetJevState();
      m = mockFetch(() => choose("closed", 0.95));
      assert.equal((await reviewLiveness({ liveStatus: "uncertain", reason: "r" }, page, { config: ENABLED, fetchImpl: m.fetchImpl })).liveStatus, "expired");
      resetJevState();
      m = mockFetch(() => choose("closed", 0.8));
      assert.equal((await reviewLiveness({ liveStatus: "uncertain", reason: "r" }, page, { config: ENABLED, fetchImpl: m.fetchImpl })).liveStatus, "uncertain");
      resetJevState();
      m = mockFetch(() => json({}, 500));
      assert.equal((await reviewLiveness({ liveStatus: "uncertain", reason: "r" }, page, { config: { ...ENABLED, maxRetries: 0 }, fetchImpl: m.fetchImpl })).source, "rules");
    },
  },
]);
