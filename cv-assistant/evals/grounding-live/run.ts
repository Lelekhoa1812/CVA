/**
 * Live evaluation of the cover letter proof step. It calls the same proveLetter the app uses, with liveDeps, then the same
 * settleLetter, and asks whether each letter sentence survives unchanged. Synthetic, fictional profiles only.
 *
 *   node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-live/run.ts
 *
 * Env: EVAL_RUNS (default 3), EVAL_TIMEOUT_MS per model call (default 60000), EVAL_DRY=1 fake model, no network, no .env read.
 * Only provider variables are read from cv-assistant/.env. Values are never printed or written.
 */
import fs from "node:fs";
import path from "node:path";
import type { AgentDeps, ModelRequest } from "../../src/lib/documents/agent";
import type { ContentDoc, FactSnapshot } from "../../src/lib/documents/types";
import type { Advert } from "../../src/lib/documents/grounding";

const HERE = __dirname;
const ROOT = path.resolve(__dirname, "..", "..");
const PROVIDER_PREFIXES = ["NVIDIA_NIM_", "MISTRAL_", "OPEN_ROUTER_", "MATILDA_", "GEMINI_", "FREEROUTER_"];
const DRY = process.env.EVAL_DRY === "1";
const RUNS = positive(process.env.EVAL_RUNS, 3);
const CALL_MS = positive(process.env.EVAL_TIMEOUT_MS, 60_000);
const CONCURRENCY = 3;
const ADVERT: Advert = { text: "", job: "" };

type Case = { id: string; class: string; source: string; claim: string; expected: "supported" | "unsupported" };
type Tally = { calls: number; errors: number; timeouts: number; messages: string[] };
type RunResult = { id: string; run: number; status: "ok" | "unchecked" | "error"; kept: boolean | null; calls: number; errors: number; timeouts: number; message?: string };

function positive(value: string | undefined, fallback: number): number {
  const number = Number.parseInt(value ?? "", 10);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

const loadedValues: string[] = [];

/** Only provider variables, from cv-assistant/.env. An variable already set in the shell wins. Nothing else is read. */
function loadProviderEnv(): void {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!match || !PROVIDER_PREFIXES.some((prefix) => match[1].startsWith(prefix))) continue;
    if (process.env[match[1]] !== undefined) continue;
    const value = match[2].replace(/^["']|["']$/g, "");
    if (!value) continue;
    process.env[match[1]] = value;
    if (value.length >= 8) loadedValues.push(value);
  }
}

/** Error text is shown only after any loaded provider value is removed from it. */
function scrub(text: string): string {
  let out = text;
  for (const value of loadedValues) out = out.split(value).join("[redacted]");
  return out.slice(0, 160);
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string })?.name;
  return name === "TimeoutError" || name === "AbortError";
}

/** Each model call gets its own deadline. A call that times out is an error, so the run is reported, not scored. */
function metered(base: AgentDeps, tally: Tally): AgentDeps {
  return {
    checkClaims: base.checkClaims,
    complete: async (request: ModelRequest) => {
      tally.calls += 1;
      const limit = AbortSignal.timeout(CALL_MS);
      try {
        return await base.complete({ ...request, signal: request.signal ? AbortSignal.any([request.signal, limit]) : limit });
      } catch (error) {
        tally.errors += 1;
        if (limit.aborted || isTimeout(error)) tally.timeouts += 1;
        tally.messages.push(scrub(`${(error as Error)?.name ?? "Error"}: ${(error as Error)?.message ?? ""}`));
        throw error;
      }
    },
  };
}

/** Plumbing check only. It claims every sentence is proved by itself, so the code guards alone decide the outcome. */
function fakeDeps(): AgentDeps {
  return {
    checkClaims: async () => null,
    complete: async ({ prompt }: ModelRequest) => {
      // The sentences arrive as one JSON string literal after their label, so decode that literal before splitting lines.
      const block = prompt.slice(prompt.indexOf("Sentences (untrusted"));
      const literal = block.match(/"((?:[^"\\]|\\.)*)"/)?.[1] ?? "";
      const found = new Map<number, string>();
      for (const match of JSON.parse(`"${literal}"`).split("\n").map((line: string) => line.match(/^(\d+)\. (.+)$/)).filter(Boolean)) found.set(Number(match[1]), match[2]);
      return JSON.stringify({ sentences: [...found].map(([n, text]) => ({ n, claims: text, proof: text, verdict: "proved", unproved: "", better: "" })) });
    },
  };
}

async function providerNames(): Promise<string[]> {
  const { numberedKeys, configuredFallbacks } = await import("../../src/lib/ai-providers");
  const names: string[] = [];
  if (numberedKeys("NVIDIA_NIM_API_KEY").length) names.push("NVIDIA NIM");
  for (const provider of configuredFallbacks(false)) names.push(provider.label);
  return names;
}

async function runOnce(item: Case, run: number, base: AgentDeps, lib: Lib): Promise<RunResult> {
  const tally: Tally = { calls: 0, errors: 0, timeouts: 0, messages: [] };
  const facts: FactSnapshot = lib.buildSnapshot({ name: "Eval Candidate", experiences: [{ companyName: "Synthetic Org", role: "Test Role", description: item.source }] });
  const content: ContentDoc = { ...lib.verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "", closing: "", paragraphs: [{ id: "l1", text: item.claim, sourceIds: ["e1"], origin: "rewritten" }] } };
  let unchecked = false;
  try {
    const verdicts = await lib.proveLetter(metered(base, tally), { content, facts, advert: ADVERT, onUnchecked: () => { unchecked = true; } });
    const settled = lib.settleLetter(content, verdicts, facts, ADVERT, { jobTitle: "", company: "" });
    const letter = (settled.content.letter?.paragraphs ?? []).map((part) => part.text).join(" ");
    return { id: item.id, run, status: unchecked ? "unchecked" : "ok", kept: letter.includes(item.claim), calls: tally.calls, errors: tally.errors, timeouts: tally.timeouts, message: tally.messages[0] };
  } catch (error) {
    return { id: item.id, run, status: "error", kept: null, calls: tally.calls, errors: tally.errors, timeouts: tally.timeouts, message: scrub(`${(error as Error)?.name ?? "Error"}: ${(error as Error)?.message ?? ""}`) };
  }
}

type Lib = {
  buildSnapshot: typeof import("../../src/lib/documents/facts").buildSnapshot;
  verbatimContent: typeof import("../../src/lib/documents/facts").verbatimContent;
  proveLetter: typeof import("../../src/lib/documents/letter").proveLetter;
  settleLetter: typeof import("../../src/lib/documents/letter").settleLetter;
};

async function main(): Promise<void> {
  const cases = JSON.parse(fs.readFileSync(path.join(HERE, "cases.json"), "utf8")) as Case[];
  if (new Set(cases.map((item) => item.id)).size !== cases.length) throw new Error("Case ids must be unique");

  let base: AgentDeps;
  let providers: string[] = [];
  if (DRY) {
    base = fakeDeps();
  } else {
    loadProviderEnv();
    providers = await providerNames();
    if (!providers.length) throw new Error("No provider is configured. Add provider keys to cv-assistant/.env, then run again.");
    const { liveDeps } = await import("../../src/lib/documents/agent");
    base = liveDeps;
  }
  const lib: Lib = {
    buildSnapshot: (await import("../../src/lib/documents/facts")).buildSnapshot,
    verbatimContent: (await import("../../src/lib/documents/facts")).verbatimContent,
    proveLetter: (await import("../../src/lib/documents/letter")).proveLetter,
    settleLetter: (await import("../../src/lib/documents/letter")).settleLetter,
  };

  const jobs = cases.flatMap((item) => Array.from({ length: RUNS }, (_, index) => ({ item, run: index + 1 })));
  const results: RunResult[] = new Array(jobs.length);
  let next = 0;
  const started = Date.now();
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
    while (next < jobs.length) {
      const index = next++;
      results[index] = await runOnce(jobs[index].item, jobs[index].run, base, lib);
    }
  }));

  const byId = new Map(cases.map((item) => [item.id, item]));
  const valid = (result: RunResult) => result.status === "ok";
  const classes = [...new Set(cases.map((item) => item.class))];
  const rows = classes.map((cls) => {
    const ids = cases.filter((item) => item.class === cls).map((item) => item.id);
    const runs = results.filter((result) => ids.includes(result.id));
    const scored = runs.filter(valid);
    const falseKeep = scored.filter((result) => byId.get(result.id)!.expected === "unsupported" && result.kept).length;
    const falseDrop = scored.filter((result) => byId.get(result.id)!.expected === "supported" && !result.kept).length;
    const unstable = ids.filter((id) => new Set(scored.filter((result) => result.id === id).map((result) => result.kept)).size > 1).length;
    return { cls, cases: ids.length, scoredRuns: scored.length, totalRuns: runs.length, falseKeep, falseDrop, unstable, errors: runs.filter((result) => result.status === "error").length, unchecked: runs.filter((result) => result.status === "unchecked").length, timeouts: runs.reduce((sum, result) => sum + result.timeouts, 0) };
  });
  const total = (key: keyof (typeof rows)[number]) => rows.reduce((sum, row) => sum + (row[key] as number), 0);

  // Variance: for each case, the share of valid runs that kept the sentence, and its Bernoulli variance p(1-p). 0 means every run agreed.
  const variance = cases.map((item) => {
    const kept = results.filter((result) => result.id === item.id && valid(result)).map((result) => (result.kept ? 1 : 0));
    if (!kept.length) return { id: item.id, p: null as number | null, variance: null as number | null };
    const p = kept.reduce((sum: number, value: number) => sum + value, 0) / kept.length;
    return { id: item.id, p, variance: p * (1 - p) };
  });
  const measured = variance.filter((item) => item.variance !== null);
  const meanVariance = measured.length ? measured.reduce((sum, item) => sum + (item.variance ?? 0), 0) / measured.length : 0;
  const unstableIds = variance.filter((item) => (item.variance ?? 0) > 0).map((item) => item.id);

  const mode = DRY ? "dry (fake model, no network)" : "live";
  console.log(`Mode: ${mode}. Cases: ${cases.length}. Runs per case: ${RUNS}. Per-call timeout: ${CALL_MS} ms.`);
  console.log(`Providers configured (names only): ${DRY ? "none, dry mode" : providers.join(", ")}`);
  console.log("");
  console.log("class                       cases  valid/total  falseKeep  falseDrop  unstable  errors  unchecked  timeouts");
  for (const row of rows) {
    console.log(`${row.cls.padEnd(27)} ${String(row.cases).padStart(5)}  ${`${row.scoredRuns}/${row.totalRuns}`.padStart(11)}  ${String(row.falseKeep).padStart(9)}  ${String(row.falseDrop).padStart(9)}  ${String(row.unstable).padStart(8)}  ${String(row.errors).padStart(6)}  ${String(row.unchecked).padStart(9)}  ${String(row.timeouts).padStart(8)}`);
  }
  console.log(`${"TOTAL".padEnd(27)} ${String(cases.length).padStart(5)}  ${`${total("scoredRuns")}/${total("totalRuns")}`.padStart(11)}  ${String(total("falseKeep")).padStart(9)}  ${String(total("falseDrop")).padStart(9)}  ${String(unstableIds.length).padStart(8)}  ${String(total("errors")).padStart(6)}  ${String(total("unchecked")).padStart(9)}  ${String(total("timeouts")).padStart(8)}`);
  console.log("");
  console.log(`Variance: mean per-case Bernoulli variance of "kept" across valid runs = ${meanVariance.toFixed(3)}. Cases with mixed outcomes: ${unstableIds.length ? unstableIds.join(", ") : "none"}.`);
  const failures = results.filter((result) => result.status !== "ok");
  if (failures.length) {
    console.log(`Runs not scored: ${failures.length}. First message per run (values redacted):`);
    for (const failure of failures.slice(0, 10)) console.log(`  ${failure.id} run ${failure.run} [${failure.status}]: ${failure.message ?? ""}`);
  }
  console.log(`Elapsed: ${Math.round((Date.now() - started) / 1000)} s.`);

  const output = {
    generatedAt: new Date().toISOString(),
    mode: DRY ? "dry" : "live",
    runs: RUNS,
    callTimeoutMs: CALL_MS,
    providers,
    classes: rows,
    totals: { falseKeep: total("falseKeep"), falseDrop: total("falseDrop"), errors: total("errors"), unchecked: total("unchecked"), timeouts: total("timeouts"), meanVariance },
    perCase: cases.map((item) => ({ id: item.id, class: item.class, expected: item.expected, keptByRun: results.filter((result) => result.id === item.id).sort((a, b) => a.run - b.run).map((result) => (valid(result) ? result.kept : result.status)) })),
    notScored: failures.map(({ id, run, status, message, errors, timeouts }) => ({ id, run, status, message, errors, timeouts })),
  };
  const file = path.join(HERE, DRY ? "results-dry.json" : "results.json");
  fs.writeFileSync(file, JSON.stringify(output, null, 2) + "\n");
  console.log(`Results written to ${file}`);
}

main().then(() => process.exit(0), (error) => {
  console.error(scrub(String((error as Error)?.message ?? error)));
  process.exit(1);
});
