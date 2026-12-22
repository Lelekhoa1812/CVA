// Tests for the CV and profile Jev decisions, the redactor and the JEV_SEND_PROFILE gate. Every network call goes to a MOCK fetch defined here.
// No FreeRouter key is configured for CVA, so nothing here proves live Jev behaviour; it proves what is sent, what is not sent, and the fallbacks.
import assert from "node:assert/strict";
import { readJevConfig, resetJevState, getJevStats, isJevProfileEnabled, decideChoices, type JevConfig } from "../../src/lib/jev/client";
import { redactForJev, redactionContextFromProfile } from "../../src/lib/jev/redact";
import { chooseLetterAngle, findDifferentFieldJobs, findUnbackedAnswers, findUngroundedSentences, rateItemRelevance, triageCvItems, triageKeywordGaps } from "../../src/lib/jev/profile-decisions";
import { selectEvidenceForJob } from "../../src/lib/cover-letter-service";
import { refineAtsReportWithJev } from "../../src/lib/career/ats-jev";
import { runSuite } from "../security/harness";

const BASE: JevConfig = { enabled: true, baseUrl: "https://gateway.example.test/v1", apiKey: "sk-fr-test-not-real", model: "jev/jev-latest", timeoutMs: 1500, maxRetries: 0, maxInputChars: 6000, hourlyBudget: 400, dailyBudget: 900, sendProfile: true };
const OFF: JevConfig = { ...BASE, sendProfile: false };

const PROFILE = { name: "Linh Tran Nguyen", email: "linh.nguyen@example.com", workEmail: "linh@work.example.org", phone: "+61 412 345 678", website: "https://linhn.dev", linkedin: "https://www.linkedin.com/in/linh-nguyen-123" };
const CTX = redactionContextFromProfile(PROFILE);

type Call = { body: { input: string; questions: Array<{ name: string; instructions: string; choices: Array<{ value: string }> }> } };
/** MOCK fetch: answers every question with pick(index, choices); records the parsed request bodies. */
function mockFetch(pick: (index: number, values: string[]) => string, confidence = 0.95) {
  const calls: Call[] = [];
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push({ body });
    const answers = body.questions.map((q: { name: string; choices: Array<{ value: string }> }, index: number) => {
      const values = q.choices.map((c) => c.value);
      const chosen = pick(index, values);
      const rest = values.filter((v) => v !== chosen);
      const probabilities = values.map((value) => ({ value, probability: value === chosen ? confidence : (1 - confidence) / rest.length }));
      return { type: "choice", name: q.name, choice: chosen, probabilities, confidence };
    });
    return new Response(JSON.stringify({ model: "jev/jev-latest", answers }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { calls, fetchImpl };
}
const failing = () => ({ fetchImpl: (async () => new Response("{}", { status: 500 })) as typeof fetch });

const ITEMS = [
  { key: "experience-0", title: "Backend Engineer", text: "Built payment APIs in Go for Linh Tran Nguyen's team. Contact linh.nguyen@example.com" },
  { key: "project-0", title: "Pottery shop site", text: "A hobby website for a ceramics stall." },
];
const JOB = "Senior backend engineer building payment systems in Go and Kubernetes. You will own APIs and on-call.";

runSuite("jev profile", [
  {
    name: "redactor removes emails, phones, links, handles, addresses, dates of birth, long IDs and credentials, and keeps the meaning",
    run: () => {
      const input = [
        "Contact: jo.bloggs@mail.example.com, +61 (0)412 345 678, 0412 345 678, 03 9123 4567.",
        "Portfolio https://jobloggs.dev/me and github.com/jobloggs and www.example.org/x, handle @jo_bloggs.",
        "Lives at Unit 4/12 Wattle Street, Richmond VIC 3121. Date of birth: 4 May 1990. TFN 123456789.",
        "api_key=abcd1234efgh5678 and sk-live1234567890abcdefgh and Bearer abcdefghijklmnop12345 and mongodb+srv://user:pw@cluster.example.net/db",
        "Led a team of 5 at Acme, cut p95 latency by 40% using Go.",
      ].join("\n");
      const out = redactForJev(input);
      for (const leaked of ["jo.bloggs", "412 345", "9123 4567", "jobloggs", "@jo_bloggs", "Wattle", "3121", "4 May 1990", "123456789", "abcd1234efgh5678", "sk-live", "abcdefghijklmnop", "cluster.example.net"]) assert.ok(!out.includes(leaked), `leaked: ${leaked}`);
      for (const kept of ["Led a team of 5 at Acme", "p95 latency by 40%", "using Go"]) assert.ok(out.includes(kept), `lost: ${kept}`);
      for (const tag of ["[email]", "[phone]", "[link]", "[handle]", "[address]", "[secret]"]) assert.ok(out.includes(tag), `missing ${tag}`);
    },
  },
  {
    name: "redactor replaces the user's own name, parts of it, emails, phone and links exactly, in any case",
    run: () => {
      const out = redactForJev("LINH TRAN NGUYEN (linh nguyen) wrote to linh@work.example.org from linhn.dev and https://www.linkedin.com/in/linh-nguyen-123, phone +61 412 345 678.", CTX);
      for (const leaked of ["LINH", "Nguyen", "nguyen", "Tran", "linh@work", "linhn.dev", "linkedin", "412 345"]) assert.ok(!out.toLowerCase().includes(leaked.toLowerCase()), `leaked: ${leaked}`);
      assert.ok(out.includes("[name]"));
    },
  },
  {
    name: "config: JEV_SEND_PROFILE is a separate flag that also needs JEV_ENABLED",
    run: () => {
      const env = { JEV_ENABLED: "true", FREEROUTER_API_KEY: "k", FREEROUTER_BASE_URL: "https://x.example.com" };
      assert.equal(isJevProfileEnabled(env as NodeJS.ProcessEnv), false);
      assert.equal(isJevProfileEnabled({ ...env, JEV_SEND_PROFILE: "true" } as NodeJS.ProcessEnv), true);
      assert.equal(isJevProfileEnabled({ JEV_SEND_PROFILE: "true" } as NodeJS.ProcessEnv), false);
      assert.equal(readJevConfig({ ...env, JEV_SEND_PROFILE: "1" } as NodeJS.ProcessEnv).sendProfile, true);
      assert.equal(readJevConfig({ ...env, JEV_SEND_PROFILE: "no" } as NodeJS.ProcessEnv).sendProfile, false);
    },
  },
  {
    name: "gate: with JEV_ENABLED on but JEV_SEND_PROFILE off, every CV decision makes zero network calls and returns its fallback",
    run: async () => {
      resetJevState();
      const m = mockFetch((_, v) => v[0]);
      const o = { config: OFF, fetchImpl: m.fetchImpl, redaction: CTX };
      assert.equal((await triageCvItems(ITEMS, JOB, o)).size, 0);
      assert.equal((await rateItemRelevance(ITEMS, JOB, o)).size, 0);
      assert.equal((await triageKeywordGaps(["kubernetes"], "resume text", o)).size, 0);
      assert.equal((await findUngroundedSentences(["I led a team of fifty engineers at Google."], "facts", o)).size, 0);
      assert.equal(await chooseLetterAngle("facts", JOB, o), null);
      assert.equal((await findDifferentFieldJobs(["Pastry Chef"], ["Backend Engineer"], o)).size, 0);
      assert.equal((await findUnbackedAnswers([{ id: "q1", question: "Years of Go?", answer: "9" }], "facts", o)).size, 0);
      assert.equal(m.calls.length, 0);
    },
  },
  {
    name: "what leaves the app: the request carries no name, email, phone or link, and instructions hold no CV text (MOCK fetch)",
    run: async () => {
      resetJevState();
      const m = mockFetch((_, v) => v[1]);
      await triageCvItems(ITEMS, JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.equal(m.calls.length, 1);
      const sent = JSON.stringify(m.calls[0].body);
      for (const leaked of ["Linh", "Nguyen", "linh.nguyen", "example.com", "412"]) assert.ok(!sent.includes(leaked), `request leaked ${leaked}`);
      assert.ok(m.calls[0].body.input.includes("Built payment APIs in Go"), "the CV content that the decision needs is still sent");
      for (const q of m.calls[0].body.questions) assert.ok(!q.instructions.includes("payment APIs"), "instructions must be static");
      assert.match(m.calls[0].body.input, /data to assess/);
    },
  },
  {
    name: "masking: accented, two-letter and hyphenated names, IDs, birth dates, plain addresses and handles are all hidden",
    run: async () => {
      const known = { name: "Zo\u00eb Le-N\u00fa\u00f1ez Ng", emails: ["zoe.ng@example.com"], phones: ["0400 111 222"], links: ["https://github.com/zoeng", "https://www.linkedin.com/in/zoeng"] };
      const hidden: Array<[string, string[]]> = [
        ["Mr Ng led it with Zo\u00eb, ZOE and Nu\u0301n\u0303ez", ["Ng", "Zo", "ZOE", "N\u00fa\u00f1ez", "Nu"]], ["Le wrote it", ["Le"]], ["telegram zoeng, site zoeng.dev", ["zoeng"]],
        ["TFN 123 456 789", ["123"]], ["Medicare 2123 45670 1", ["45670"]], ["passport no. PA1234567", ["PA123"]], ["licence number: 12345678", ["1234"]],
        ["Born 12/03/1990", ["1990"]], ["12 smith street, Carlton", ["smith"]], ["PO Box 123", ["123"]], ["employee ID 48213", ["48213"]], ["Referee: Dana Park, 9555 1234", ["Dana", "9555"]],
      ];
      for (const [text, secrets] of hidden) for (const secret of secrets) assert.ok(!redactForJev(text, known).includes(secret), `${text} => ${redactForJev(text, known)}`);
      const dana = redactionContextFromProfile({ name: "Łukasz Søren Đức" });
      for (const [text, secrets] of [
        ["Lives at 12 smith st carlton", ["smith"]], ["22 The Esplanade, St Kilda", ["Esplanade"]], ["Carlton, Victoria 3053", ["3053"]], ["D.O.B. 12/03/1990", ["1990"]], ["Birth date: 12.03.1990", ["1990"]],
        ["Referees: Helen Moss, Tom Hall", ["Moss", "Hall"]], ["Referees:\nHelen Moss, Manager\nTom Hall", ["Moss", "Hall"]], ["Call 415.555.0134", ["555"]], ["Passport number: PA 1234567", ["1234567"]],
        ["Key github_pat_11ABCDEFG0123456789abcdef", ["11ABC"]], ["Key glpat-abcdefghij0123456789", ["abcdefghij"]], ["Lukasz led; Soren and Duc agreed", ["Lukasz", "Soren", "Duc"]],
      ] as Array<[string, string[]]>) for (const secret of secrets) assert.ok(!redactForJev(text, dana).includes(secret), `${text} => ${redactForJev(text, dana)}`);
      for (const kept of ["Reference: architecture for cloud data", "Reference: ISO 27001 controls", "Processed 12 000 000 records", "Student 2019-2022", "Maintained @angular/core", "Token: based auth", "Ran 10 High Street stores", "Government of Victoria 2019"]) assert.equal(redactForJev(kept, dana), kept);
      for (const kept of ["Used GitHub and Node.js from 2019 to 2023", "Saved 1,200,000 dollars in 2021 2022 2023", "Led a team; legal staff of 12", "A 5 year road map"]) assert.equal(redactForJev(kept, known), kept);
    },
  },
  {
    name: "masking happens before text is cut, so half an email or name is never sent (MOCK fetch)",
    run: async () => {
      resetJevState();
      const m = mockFetch((_, v) => v[1]);
      for (let pad = 60; pad < 80; pad++) await triageCvItems([{ key: "a", title: `${"x".repeat(pad)} linh.nguyen@example.com`, text: "Built APIs" }], JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.ok(m.calls.length > 0);
      for (const call of m.calls) assert.ok(!/linh|nguyen/i.test(JSON.stringify(call.body)));
    },
  },
  {
    name: "triage: lead, keep, shorten and drop come back per item; a low-confidence answer changes nothing",
    run: async () => {
      resetJevState();
      let m = mockFetch((i) => (i === 0 ? "lead" : "drop"));
      const out = await triageCvItems(ITEMS, JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.equal(out.get("experience-0"), "lead");
      assert.equal(out.get("project-0"), "drop");
      resetJevState();
      m = mockFetch(() => "drop", 0.4);
      assert.equal((await triageCvItems(ITEMS, JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX })).size, 0);
    },
  },
  {
    name: "relevance ranks items; keyword triage removes only confident synonym and noise verdicts and keeps unsure ones as gaps",
    run: async () => {
      resetJevState();
      let m = mockFetch((i) => (i === 0 ? "high" : "low"));
      const rel = await rateItemRelevance(ITEMS, JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.equal(rel.get("experience-0"), "high");
      resetJevState();
      m = mockFetch((i) => ["covered_by_synonym", "not_a_skill", "real_gap"][i]);
      const kw = await triageKeywordGaps(["k8s", "synergy", "cobol"], "ran Kubernetes clusters", { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.deepEqual([...kw.entries()], [["k8s", "covered_by_synonym"], ["synergy", "not_a_skill"]]);
      resetJevState();
      m = mockFetch(() => "covered_by_synonym", 0.6);
      assert.equal((await triageKeywordGaps(["k8s"], "x", { config: BASE, fetchImpl: m.fetchImpl })).size, 0);
    },
  },
  {
    name: "ATS report: refined with Jev when on, identical when off or failing",
    run: async () => {
      resetJevState();
      const report = { supportedClaims: 1, unsupportedClaims: 0, keywordCoverage: 33, missingKeywords: ["k8s", "synergy"], warnings: ["Keyword coverage is below the recommended ATS floor."], passed: false } as never;
      const m = mockFetch((i) => (i === 0 ? "covered_by_synonym" : "not_a_skill"));
      const refined = await refineAtsReportWithJev(report, "Kubernetes ops", PROFILE, { config: BASE, fetchImpl: m.fetchImpl });
      assert.deepEqual(refined.missingKeywords, []);
      assert.equal(refined.keywordCoverage, 100);
      assert.equal(refined.passed, true);
      assert.deepEqual(refined.warnings, []);
      resetJevState();
      assert.deepEqual(await refineAtsReportWithJev(report, "x", PROFILE, { config: OFF }), report);
      assert.deepEqual(await refineAtsReportWithJev(report, "x", PROFILE, { config: BASE, ...failing() }), report);
    },
  },
  {
    name: "claim grounding is escalate-only: it can add a sentence to flag, needs 0.8, and a failure flags nothing",
    run: async () => {
      resetJevState();
      const sentences = ["I led a team of fifty engineers at Google.", "I built payment APIs in Go at Acme Pay."];
      let m = mockFetch((i) => (i === 0 ? "not_supported" : "supported"));
      const flagged = await findUngroundedSentences(sentences, "Backend Engineer at Acme Pay: built payment APIs in Go.", { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.deepEqual([...flagged], [sentences[0]]);
      resetJevState();
      m = mockFetch(() => "not_supported", 0.7);
      assert.equal((await findUngroundedSentences(sentences, "facts", { config: BASE, fetchImpl: m.fetchImpl })).size, 0);
      resetJevState();
      assert.equal((await findUngroundedSentences(sentences, "facts", { config: BASE, ...failing() })).size, 0);
    },
  },
  {
    name: "letter angle returns a fixed hint that adds no facts, or null when unsure",
    run: async () => {
      resetJevState();
      let m = mockFetch(() => "measurable_impact");
      const angle = await chooseLetterAngle("Cut latency 40%", JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.equal(angle?.angle, "measurable_impact");
      assert.match(angle?.hint || "", /Use no figure the CV does not contain/);
      resetJevState();
      m = mockFetch(() => "technical_depth", 0.3);
      assert.equal(await chooseLetterAngle("facts", JOB, { config: BASE, fetchImpl: m.fetchImpl }), null);
    },
  },
  {
    name: "role family and answer support only ever return things to hold back (different field, unbacked answer)",
    run: async () => {
      resetJevState();
      let m = mockFetch((i) => (i === 0 ? "different" : "same"));
      const different = await findDifferentFieldJobs(["Pastry Chef", "Platform Engineer"], ["Backend Engineer"], { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.deepEqual([...different], ["Pastry Chef"]);
      assert.ok(!JSON.stringify(m.calls[0].body).includes("Acme"), "employers are never sent");
      resetJevState();
      m = mockFetch((i) => (i === 0 ? "not_supported" : "supported"));
      const unbacked = await findUnbackedAnswers([{ id: "a", question: "Years of Rust?", answer: "8" }, { id: "b", question: "Years of Go?", answer: "5" }], "Go for 5 years", { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
      assert.deepEqual([...unbacked], ["a"]);
    },
  },
  {
    name: "logging and stats hold decision names and counts only, never request or answer text",
    run: async () => {
      resetJevState();
      const lines: string[] = [];
      const original = console.info;
      console.info = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
      try {
        const m = mockFetch((_, v) => v[0]);
        await triageCvItems(ITEMS, JOB, { config: BASE, fetchImpl: m.fetchImpl, redaction: CTX });
        await findUngroundedSentences(["I led a team of fifty engineers at Google."], "Backend facts", { config: BASE, ...failing(), redaction: CTX });
      } finally {
        console.info = original;
      }
      const logged = lines.join("\n");
      assert.match(logged, /decision=cv_item_triage outcome=ok questions=2/);
      assert.match(logged, /decision=letter_claim_grounding outcome=http_error/);
      for (const leaked of ["payment", "Google", "Linh", "Backend"]) assert.ok(!logged.includes(leaked), `log leaked ${leaked}`);
      const stats = JSON.stringify(getJevStats());
      assert.ok(!stats.includes("payment") && !stats.includes("Google"));
    },
  },
  {
    name: "daily budget caps calls under the gateway allowance and the caller falls back",
    run: async () => {
      resetJevState();
      const m = mockFetch((_, v) => v[0]);
      const config = { ...BASE, dailyBudget: 2 };
      const Q = { name: "q", instructions: "i", choices: [{ value: "a", description: "A" }, { value: "b", description: "B" }] };
      assert.ok((await decideChoices("one", [Q], { config, fetchImpl: m.fetchImpl })).ok);
      assert.ok((await decideChoices("two", [Q], { config, fetchImpl: m.fetchImpl })).ok);
      const third = await decideChoices("three", [Q], { config, fetchImpl: m.fetchImpl });
      assert.deepEqual(third, { ok: false, reason: "budget" });
      assert.equal(m.calls.length, 2);
    },
  },
  {
    name: "evidence selection: with Jev profile on, relevance decides when the model ranking fails; off, word overlap decides (MOCK fetch via globalThis)",
    run: async () => {
      const items = [
        { index: 0, type: "experience" as const, title: "Pottery", summary: "ceramics stall", description: "sold bowls" },
        { index: 1, type: "experience" as const, title: "Platform", summary: "go services", description: "payments kubernetes" },
        { index: 2, type: "project" as const, title: "Blog", summary: "writing", description: "posts" },
      ];
      const saved = { fetch: globalThis.fetch, env: { ...process.env } };
      for (let n = 1; n <= 9; n++) delete process.env[`NVIDIA_NIM_API_KEY_${n}`];
      Object.assign(process.env, { JEV_ENABLED: "true", JEV_SEND_PROFILE: "true", FREEROUTER_API_KEY: "sk-fr-test-not-real", FREEROUTER_BASE_URL: "https://gateway.example.test" });
      const jevCalls: string[] = [];
      globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
        if (!String(url).startsWith("https://gateway.example.test/v1/decisions")) return new Response("{}", { status: 500 });
        const body = JSON.parse(String(init?.body));
        jevCalls.push(body.input);
        // MOCK Jev: item [1] (the one the posting is about) is high, the others low.
        const answers = body.questions.map((q: { name: string }, index: number) => ({ type: "choice", name: q.name, choice: index === 0 ? "low" : index === 1 ? "high" : "low", confidence: 0.9, probabilities: [{ value: "high", probability: index === 1 ? 0.9 : 0.05 }, { value: "medium", probability: 0.05 }, { value: "low", probability: index === 1 ? 0.05 : 0.9 }] }));
        return new Response(JSON.stringify({ model: "jev/jev-latest", answers }), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch;
      try {
        resetJevState();
        const on = await selectEvidenceForJob(items, "Payments platform engineer, Go, kubernetes", undefined, 2, CTX);
        assert.equal(on[0].index, 1);
        assert.equal(jevCalls.length, 1);
        process.env.JEV_SEND_PROFILE = "false";
        resetJevState();
        const off = await selectEvidenceForJob(items, "Payments platform engineer, Go, kubernetes", undefined, 2, CTX);
        assert.equal(jevCalls.length, 1, "no Jev call when the profile flag is off");
        assert.equal(off[0].index, 1, "word overlap still ranks the payments item first");
      } finally {
        globalThis.fetch = saved.fetch;
        for (const key of Object.keys(process.env)) if (!(key in saved.env)) delete process.env[key];
        Object.assign(process.env, saved.env);
      }
    },
  },
]);
