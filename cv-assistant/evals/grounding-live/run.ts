/**
 * Live evaluation of the cover letter and resume-line proof steps. It calls the same functions the app uses, with liveDeps:
 *   letter     cases.json: one sentence per letter, proveLetter then settleLetter. "kept" = the sentence survives unchanged.
 *   lines      cases-lines.json: one rewritten resume line, proveLines. "kept" = no problem is reported for the line.
 *   paragraphs cases-paragraphs.json: 3-5 sentence letter paragraphs, proveLetter then settleLetter. Each sentence is a unit.
 *
 *   node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-live/run.ts
 *
 * Env: EVAL_SET=letter|lines|paragraphs|all (default letter), EVAL_RUNS (default 3), EVAL_TIMEOUT_MS per model call (default 60000),
 * EVAL_DRY=1 fake model, no network, no .env read. Only provider variables are read from cv-assistant/.env. Values are never printed.
 * Synthetic, fictional profiles only.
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
const SETS = ["letter", "lines", "paragraphs", "all"] as const;
type SetName = (typeof SETS)[number];
const SET = (process.env.EVAL_SET ?? "letter") as SetName;
const RUNS = positive(process.env.EVAL_RUNS, 3);
const CALL_MS = positive(process.env.EVAL_TIMEOUT_MS, 60_000);
const CONCURRENCY = 3;
const ADVERT: Advert = { text: "", job: "" };

type Label = "supported" | "unsupported";
type LetterCase = { id: string; class: string; source: string; claim: string; expected: Label };
type LineCase = { id: string; class: string; block: "bullet" | "summary"; sources: string[]; line: string; expected: Label };
type ParagraphCase = { id: string; profile: Array<{ company: string; role: string; description: string }>; sentences: Array<{ text: string; class: string; expected: Label }> };
/** One scored unit: a letter case, a resume line, or one sentence of a paragraph. */
type Unit = { id: string; class: string; expected: Label };
type Tally = { calls: number; errors: number; timeouts: number; messages: string[] };
type Outcome = { unit: string; run: number; status: "ok" | "unchecked" | "error"; kept: boolean | null; calls: number; errors: number; timeouts: number; message?: string };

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

const freshTally = (): Tally => ({ calls: 0, errors: 0, timeouts: 0, messages: [] });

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

/** Decodes the JSON string literal that dataBlock writes after a label. */
function decodeBlock(prompt: string, label: string): string {
  const block = prompt.slice(prompt.indexOf(label));
  const literal = block.match(/"((?:[^"\\]|\\.)*)"/)?.[1] ?? "";
  return JSON.parse(`"${literal}"`);
}

/** Plumbing check only. It claims every sentence and line is proved by itself, so the code guards alone decide the outcome. */
function fakeDeps(): AgentDeps {
  return {
    checkClaims: async () => null,
    complete: async ({ prompt }: ModelRequest) => {
      if (prompt.includes("resume lines against")) {
        const numbers = decodeBlock(prompt, "Lines (untrusted").split("\n").map((line: string) => line.match(/^(\d+)\. /)?.[1]).filter(Boolean).map(Number);
        return JSON.stringify({ lines: numbers.map((n: number) => ({ n, added: "" })) });
      }
      // The sentences arrive as one JSON string literal after their label, so decode that literal before splitting lines.
      const found = new Map<number, string>();
      const matches = decodeBlock(prompt, "Sentences (untrusted").split("\n").map((line: string) => line.match(/^(\d+)\. (.+)$/)).filter((match: RegExpMatchArray | null): match is RegExpMatchArray => Boolean(match));
      for (const match of matches) found.set(Number(match[1]), match[2]);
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

type Lib = {
  buildSnapshot: typeof import("../../src/lib/documents/facts").buildSnapshot;
  verbatimContent: typeof import("../../src/lib/documents/facts").verbatimContent;
  proveLetter: typeof import("../../src/lib/documents/letter").proveLetter;
  proveLines: typeof import("../../src/lib/documents/letter").proveLines;
  settleLetter: typeof import("../../src/lib/documents/letter").settleLetter;
  splitSentences: typeof import("../../src/lib/text/sentences").splitSentences;
};

/** The letter set, as before: one sentence, one paragraph, checked and settled exactly as the app does. */
async function letterJob(item: LetterCase, run: number, base: AgentDeps, lib: Lib): Promise<Outcome[]> {
  const tally = freshTally();
  const facts: FactSnapshot = lib.buildSnapshot({ name: "Eval Candidate", experiences: [{ companyName: "Synthetic Org", role: "Test Role", description: item.source }] });
  const content: ContentDoc = { ...lib.verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "", closing: "", paragraphs: [{ id: "l1", text: item.claim, sourceIds: ["e1"], origin: "rewritten" }] } };
  let unchecked = false;
  try {
    const verdicts = await lib.proveLetter(metered(base, tally), { content, facts, advert: ADVERT, onUnchecked: () => { unchecked = true; } });
    const settled = lib.settleLetter(content, verdicts, facts, ADVERT, { jobTitle: "", company: "" });
    const letter = (settled.content.letter?.paragraphs ?? []).map((part) => part.text).join(" ");
    return [{ unit: item.id, run, status: unchecked ? "unchecked" : "ok", kept: letter.includes(item.claim), calls: tally.calls, errors: tally.errors, timeouts: tally.timeouts, message: tally.messages[0] }];
  } catch (error) {
    return failure([item.id], run, tally, error);
  }
}

/** The resume-line set: one rewritten line, held against the facts it was rewritten from. A problem for the line means not kept. */
async function lineJob(item: LineCase, run: number, base: AgentDeps, lib: Lib): Promise<Outcome[]> {
  const tally = freshTally();
  const experiences = item.block === "bullet" ? item.sources.map((description, index) => ({ companyName: `Synthetic Org ${index + 1}`, role: "Test Role", description })) : [];
  const facts = lib.buildSnapshot({ name: "Eval Candidate", experiences, profileSummary: item.block === "summary" ? item.sources.join("\n") : "" });
  const ids = facts.experience.map((entry) => entry.id);
  const blockId = item.block === "summary" ? "summary-line" : "line-1";
  const content: ContentDoc = item.block === "summary"
    ? { ...lib.verbatimContent("resume", facts), summary: { id: blockId, text: item.line, sourceIds: ["summary"], origin: "rewritten" } }
    : { ...lib.verbatimContent("resume", facts), experience: [{ factId: ids[0], bullets: [{ id: blockId, text: item.line, sourceIds: ids, origin: "rewritten" }] }] };
  try {
    const found = await lib.proveLines(metered(base, tally), { content, facts });
    const flagged = found.problems.some((problem) => problem.blockId === blockId);
    return [{ unit: item.id, run, status: found.checked ? "ok" : "unchecked", kept: !flagged, calls: tally.calls, errors: tally.errors, timeouts: tally.timeouts, message: tally.messages[0] }];
  } catch (error) {
    return failure([item.id], run, tally, error);
  }
}

/** The paragraph set: a whole letter paragraph through proveLetter and settleLetter. Each sentence is kept or not on its own. */
async function paragraphJob(item: ParagraphCase, run: number, base: AgentDeps, lib: Lib): Promise<Outcome[]> {
  const tally = freshTally();
  const units = item.sentences.map((_, index) => `${item.id}.${index + 1}`);
  const facts = lib.buildSnapshot({ name: "Eval Candidate", experiences: item.profile.map((job) => ({ companyName: job.company, role: job.role, description: job.description })) });
  const ids = facts.experience.map((entry) => entry.id);
  const text = item.sentences.map((sentence) => sentence.text).join(" ");
  const content: ContentDoc = { ...lib.verbatimContent("letter", facts), letter: { date: "", recipient: [], greeting: "", closing: "", paragraphs: [{ id: item.id, text, sourceIds: ids, origin: "rewritten" }] } };
  let unchecked = false;
  try {
    const verdicts = await lib.proveLetter(metered(base, tally), { content, facts, advert: ADVERT, onUnchecked: () => { unchecked = true; } });
    const settled = lib.settleLetter(content, verdicts, facts, ADVERT, { jobTitle: "", company: "" });
    const letter = (settled.content.letter?.paragraphs ?? []).map((part) => part.text).join(" ");
    return item.sentences.map((sentence, index) => ({ unit: units[index], run, status: unchecked ? "unchecked" : "ok", kept: letter.includes(sentence.text), calls: tally.calls, errors: tally.errors, timeouts: tally.timeouts, message: tally.messages[0] }));
  } catch (error) {
    return failure(units, run, tally, error);
  }
}

function failure(units: string[], run: number, tally: Tally, error: unknown): Outcome[] {
  const message = scrub(`${(error as Error)?.name ?? "Error"}: ${(error as Error)?.message ?? ""}`);
  return units.map((unit) => ({ unit, run, status: "error", kept: null, calls: tally.calls, errors: tally.errors, timeouts: tally.timeouts, message }));
}

function readCases<T>(file: string): T[] {
  return JSON.parse(fs.readFileSync(path.join(HERE, file), "utf8")) as T[];
}

/** Checks each case before any model call: unique ids, valid labels, and sentence splits that match the labels. */
function validate(lib: Lib, letters: LetterCase[], lines: LineCase[], paragraphs: ParagraphCase[]): void {
  for (const [name, ids] of [["cases.json", letters.map((item) => item.id)], ["cases-lines.json", lines.map((item) => item.id)], ["cases-paragraphs.json", paragraphs.map((item) => item.id)]] as const) {
    if (new Set(ids).size !== ids.length) throw new Error(`Case ids must be unique in ${name}`);
  }
  for (const item of lines) {
    if (lib.splitSentences(item.line).length !== 1) throw new Error(`${item.id}: a resume line must be one sentence`);
    if (item.block !== "bullet" && item.block !== "summary") throw new Error(`${item.id}: block must be bullet or summary`);
  }
  for (const item of paragraphs) {
    const count = item.sentences.length;
    if (count < 3 || count > 5) throw new Error(`${item.id}: a paragraph needs 3 to 5 sentences`);
    const split = lib.splitSentences(item.sentences.map((sentence) => sentence.text).join(" "));
    if (split.length !== count || split.some((sentence, index) => sentence !== item.sentences[index].text)) throw new Error(`${item.id}: sentence split does not match the labelled sentences`);
  }
  const all = [...letters.map((item) => item.id), ...lines.map((item) => item.id), ...paragraphs.flatMap((item) => item.sentences.map((_, index) => `${item.id}.${index + 1}`))];
  if (new Set(all).size !== all.length) throw new Error("Unit ids must be unique across the sets");
}

async function main(): Promise<void> {
  if (!SETS.includes(SET)) throw new Error(`EVAL_SET must be one of ${SETS.join(", ")}`);
  const useLetters = SET === "letter" || SET === "all";
  const useLines = SET === "lines" || SET === "all";
  const useParagraphs = SET === "paragraphs" || SET === "all";

  const facts = await import("../../src/lib/documents/facts");
  const letter = await import("../../src/lib/documents/letter");
  const lib: Lib = {
    buildSnapshot: facts.buildSnapshot,
    verbatimContent: facts.verbatimContent,
    proveLetter: letter.proveLetter,
    proveLines: letter.proveLines,
    settleLetter: letter.settleLetter,
    splitSentences: (await import("../../src/lib/text/sentences")).splitSentences,
  };

  const letters = useLetters ? readCases<LetterCase>("cases.json") : [];
  const lines = useLines ? readCases<LineCase>("cases-lines.json") : [];
  const paragraphs = useParagraphs ? readCases<ParagraphCase>("cases-paragraphs.json") : [];
  validate(lib, letters, lines, paragraphs);

  const units: Unit[] = [
    ...letters.map((item) => ({ id: item.id, class: item.class, expected: item.expected })),
    ...lines.map((item) => ({ id: item.id, class: `line:${item.class}`, expected: item.expected })),
    ...paragraphs.flatMap((item) => item.sentences.map((sentence, index) => ({ id: `${item.id}.${index + 1}`, class: `para:${sentence.class}`, expected: sentence.expected }))),
  ];
  const byId = new Map(units.map((unit) => [unit.id, unit]));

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

  const jobs: Array<() => Promise<Outcome[]>> = [];
  for (let run = 1; run <= RUNS; run += 1) {
    for (const item of letters) jobs.push(() => letterJob(item, run, base, lib));
    for (const item of lines) jobs.push(() => lineJob(item, run, base, lib));
    for (const item of paragraphs) jobs.push(() => paragraphJob(item, run, base, lib));
  }
  const batches: Outcome[][] = new Array(jobs.length);
  let next = 0;
  const started = Date.now();
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, async () => {
    while (next < jobs.length) {
      const index = next++;
      batches[index] = await jobs[index]();
    }
  }));
  const results = batches.flat();

  const valid = (result: Outcome) => result.status === "ok";
  const classes = [...new Set(units.map((unit) => unit.class))];
  const rows = classes.map((cls) => {
    const ids = units.filter((unit) => unit.class === cls).map((unit) => unit.id);
    const runs = results.filter((result) => ids.includes(result.unit));
    const scored = runs.filter(valid);
    const falseKeep = scored.filter((result) => byId.get(result.unit)!.expected === "unsupported" && result.kept).length;
    const falseDrop = scored.filter((result) => byId.get(result.unit)!.expected === "supported" && !result.kept).length;
    const unstable = ids.filter((id) => new Set(scored.filter((result) => result.unit === id).map((result) => result.kept)).size > 1).length;
    return { cls, cases: ids.length, scoredRuns: scored.length, totalRuns: runs.length, falseKeep, falseDrop, unstable, errors: runs.filter((result) => result.status === "error").length, unchecked: runs.filter((result) => result.status === "unchecked").length, timeouts: runs.reduce((sum, result) => sum + result.timeouts, 0) };
  });
  const total = (key: keyof (typeof rows)[number]) => rows.reduce((sum, row) => sum + (row[key] as number), 0);

  // Variance: for each unit, the share of valid runs that kept it, and its Bernoulli variance p(1-p). 0 means every run agreed.
  const variance = units.map((unit) => {
    const kept = results.filter((result) => result.unit === unit.id && valid(result)).map((result) => (result.kept ? 1 : 0));
    if (!kept.length) return { id: unit.id, p: null as number | null, variance: null as number | null };
    const p = kept.reduce((sum: number, value: number) => sum + value, 0) / kept.length;
    return { id: unit.id, p, variance: p * (1 - p) };
  });
  const measured = variance.filter((item) => item.variance !== null);
  const meanVariance = measured.length ? measured.reduce((sum, item) => sum + (item.variance ?? 0), 0) / measured.length : 0;
  const unstableIds = variance.filter((item) => (item.variance ?? 0) > 0).map((item) => item.id);

  const mode = DRY ? "dry (fake model, no network)" : "live";
  console.log(`Mode: ${mode}. Set: ${SET}. Units: ${units.length} (letter ${letters.length}, lines ${lines.length}, paragraph sentences ${paragraphs.reduce((sum, item) => sum + item.sentences.length, 0)}). Runs per unit: ${RUNS}. Per-call timeout: ${CALL_MS} ms.`);
  console.log(`Providers configured (names only): ${DRY ? "none, dry mode" : providers.join(", ")}`);
  console.log("");
  console.log("class                       units  valid/total  falseKeep  falseDrop  unstable  errors  unchecked  timeouts");
  for (const row of rows) {
    console.log(`${row.cls.padEnd(27)} ${String(row.cases).padStart(5)}  ${`${row.scoredRuns}/${row.totalRuns}`.padStart(11)}  ${String(row.falseKeep).padStart(9)}  ${String(row.falseDrop).padStart(9)}  ${String(row.unstable).padStart(8)}  ${String(row.errors).padStart(6)}  ${String(row.unchecked).padStart(9)}  ${String(row.timeouts).padStart(8)}`);
  }
  console.log(`${"TOTAL".padEnd(27)} ${String(units.length).padStart(5)}  ${`${total("scoredRuns")}/${total("totalRuns")}`.padStart(11)}  ${String(total("falseKeep")).padStart(9)}  ${String(total("falseDrop")).padStart(9)}  ${String(unstableIds.length).padStart(8)}  ${String(total("errors")).padStart(6)}  ${String(total("unchecked")).padStart(9)}  ${String(total("timeouts")).padStart(8)}`);
  console.log("");
  console.log(`Variance: mean per-unit Bernoulli variance of "kept" across valid runs = ${meanVariance.toFixed(3)}. Units with mixed outcomes: ${unstableIds.length ? unstableIds.join(", ") : "none"}.`);
  const failures = results.filter((result) => result.status !== "ok");
  if (failures.length) {
    console.log(`Runs not scored: ${failures.length}. First message per run (values redacted):`);
    for (const failed of failures.slice(0, 10)) console.log(`  ${failed.unit} run ${failed.run} [${failed.status}]: ${failed.message ?? ""}`);
  }
  console.log(`Elapsed: ${Math.round((Date.now() - started) / 1000)} s.`);

  const output = {
    generatedAt: new Date().toISOString(),
    mode: DRY ? "dry" : "live",
    set: SET,
    runs: RUNS,
    callTimeoutMs: CALL_MS,
    providers,
    classes: rows,
    totals: { falseKeep: total("falseKeep"), falseDrop: total("falseDrop"), errors: total("errors"), unchecked: total("unchecked"), timeouts: total("timeouts"), meanVariance },
    perCase: units.map((unit) => ({ id: unit.id, class: unit.class, expected: unit.expected, keptByRun: results.filter((result) => result.unit === unit.id).sort((a, b) => a.run - b.run).map((result) => (valid(result) ? result.kept : result.status)) })),
    notScored: failures.map(({ unit, run, status, message, errors, timeouts }) => ({ id: unit, run, status, message, errors, timeouts })),
  };
  // The letter set keeps its original file names. Other sets write their own files, so a run never overwrites another set's results.
  const suffix = SET === "letter" ? "" : `-${SET}`;
  const file = path.join(HERE, `results${suffix}${DRY ? "-dry" : ""}.json`);
  fs.writeFileSync(file, JSON.stringify(output, null, 2) + "\n");
  console.log(`Results written to ${file}`);
}

main().then(() => process.exit(0), (error) => {
  console.error(scrub(String((error as Error)?.message ?? error)));
  process.exit(1);
});
