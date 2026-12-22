import { writeFileSync, mkdirSync } from "node:fs";
import mongoose, { Types } from "mongoose";
import { contentHash } from "../../src/lib/documents/facts";
import { pdfToImages } from "../../src/lib/documents/pdf-read";
import { advanceRun, bufferOf, defaultDeps } from "../../src/lib/documents/run";
import * as service from "../../src/lib/documents/service";
import type { CheckReport, ContentDoc, Design } from "../../src/lib/documents/types";
import { DocumentRunModel } from "../../src/lib/models/DocumentRun";
import { DocumentVersionModel } from "../../src/lib/models/DocumentVersion";
import { UserModel } from "../../src/lib/models/User";
import { connectTestDatabase } from "./harness";
import { MARCUS, PRIYA } from "./people";

// Real models, an invented person, a local database. Not part of test:documents. PERSON=nurse uses the nurse instead of the engineer.
//   MONGO_URI=mongodb://127.0.0.1:27099 node --env-file=.env -r tsconfig-paths/register -r sucrase/register/ts tests/documents/live.ts <folder> [max calls]
const [folder, cap = "25"] = process.argv.slice(2);
const STYLES = (process.env.STYLES || [
  "Make it look like a page from a well set novel: warm paper-brown accent, small centred section headings, generous margins",
  "Give it a bold Swiss poster feel: big heavy name, black and red, strict left alignment, thick rules",
  "Something calm for a hospital job, soft teal, with a pale band behind my name and thin lines between sections",
  "Terminal look, dates in monospace, dark green, compact",
].join("|")).split("|").filter(Boolean);
const NURSE = process.env.PERSON === "nurse";
const PERSON = NURSE ? MARCUS : PRIYA;
// Each advertisement asks for things the person does not have, so a letter that claims them shows up.
const JOB = NURSE
  ? { jobTitle: "Clinical Nurse", company: "Lakeside Aged Care", jobText: "Clinical Nurse. You will lead evening shifts, plan care with residents and families, and coach new staff. AHPRA registration, a first aid certificate and BestMed experience are required. A Graduate Certificate in Gerontology is desirable." }
  : { jobTitle: "Platform Engineer", company: "Southern Rail Freight", jobText: "Platform Engineer. You will run TypeScript services on AWS that dispatchers rely on through the night, improve releases and testing, and mentor two engineers. PostgreSQL and Kafka experience is useful. Kubernetes is desirable." };
let calls = 0;

void (async () => {
  await connectTestDatabase();
  mkdirSync(folder, { recursive: true });
  const deps: typeof defaultDeps = {
    ...defaultDeps,
    async complete(request) {
      if (calls >= Number(cap)) throw new Error("Call budget for this evaluation is used");
      calls += 1;
      const started = Date.now();
      try { const text = await defaultDeps.complete(request); console.log(`   ${request.purpose} ${Date.now() - started} ms, ${text.length} characters`); return text; } catch (error) { console.log(`   ${request.purpose} failed after ${Date.now() - started} ms: ${error instanceof Error ? error.name : ""}`); throw error; }
    },
    async checkClaims(args) { if (calls + 2 > Number(cap)) throw new Error("Budget"); calls += 2; const result = await defaultDeps.checkClaims(args); console.log("   claim check:", result ?? "clean"); return result; },
  };
  deps.render = async (request) => {
    const result = await defaultDeps.render(request);
    writeFileSync(`${folder}/attempt-${Date.now()}.json`, JSON.stringify({ design: request.design, issues: result.checks.issues }, null, 2));
    console.log("   print:", result.checks.issues.map((issue) => `${issue.blocking ? "BLOCKING " : ""}${issue.message}`).join(" | ") || "clean");
    return result;
  };
  const _id = new Types.ObjectId();
  await UserModel.collection.insertOne({ _id, username: `live-${_id}`, password: "x", profile: PERSON } as never);
  const user = String(_id);
  let good = 0;
  async function report(name: string, documentId: string, runId: string, began: number, baseHash?: string) {
    // Each call stands for one function invocation. A long turn is carried on by the next, as polling does.
    for (let i = 0; i < 4 && (await DocumentRunModel.exists({ _id: runId, status: "running" })); i += 1) await advanceRun(runId, deps);
    const run = (await DocumentRunModel.findById(runId).lean())!;
    console.log(`== ${name}: ${run.status} in ${Math.round((Date.now() - began) / 1000)} s, ${JSON.stringify(run.used)}\n   ${run.reply}`);
    if (!run.versionId) return null;
    const version = (await DocumentVersionModel.findById(run.versionId).lean())!;
    const checks = version.checks as CheckReport;
    const hash = contentHash(version.content as ContentDoc);
    const unchanged = !baseHash || hash === baseHash;
    if (checks.passed && unchanged && run.status === "done") good += 1;
    const design = version.design as Design;
    console.log(`   passed ${checks.passed}, facts and wording unchanged ${unchanged}, seed ${design.seed}, ${design.css.length} characters of own CSS, review ${JSON.stringify(version.review)}\n   warnings ${JSON.stringify(version.warnings)}`);
    writeFileSync(`${folder}/${name}.pdf`, bufferOf(version.pdf));
    writeFileSync(`${folder}/${name}.json`, JSON.stringify({ design, content: version.content }, null, 2));
    for (const [i, image] of (await pdfToImages(bufferOf(version.pdf))).entries()) writeFileSync(`${folder}/${name}-${i + 1}.png`, image.png);
    return { id: String(version._id), hash };
  }
  let total = 0;
  const resume = await service.createDocument(user, { kind: "resume", ...JOB, instruction: "Make a resume for this job. Elegant and understated, deep green." });
  total += 1;
  // PLAIN=1 starts from the profile's own words, which leaves the call budget for the styles.
  if (process.env.PLAIN) await advanceRun(resume.runId, { ...deps, complete: async () => { throw new Error("offline"); } });
  const first = await report("create-resume", resume.id, resume.runId, Date.now());
  if (first) for (const [i, style] of STYLES.entries()) {
    total += 1;
    const current = (await service.getDocument(user, resume.id)).document.currentVersionId;
    if (current !== first.id) await service.restoreVersion(user, resume.id, first.id);
    const { runId } = await service.startTurn(user, resume.id, style);
    await report(`style-${i + 1}`, resume.id, runId, Date.now(), first.hash);
  }
  if (!process.env.NO_LETTER) {
    total += 1;
    const letter = await service.createDocument(user, { kind: "letter", ...JOB, instruction: "Write a short letter, warm but direct. Burgundy, set in Garamond." });
    await report("create-letter", letter.id, letter.runId, Date.now());
  }
  console.log(`${good} of ${total} turns finished with a page that passed; ${calls} model calls`);
  await mongoose.disconnect();
})();
