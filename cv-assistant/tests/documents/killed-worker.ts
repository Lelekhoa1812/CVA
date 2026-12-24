import { advanceRun } from "../../src/lib/documents/run";
import { DocumentVersionModel } from "../../src/lib/models/DocumentVersion";
import type { RunStep } from "../../src/lib/documents/types";
import { fakeDeps, GOOD_REVIEW, STYLE_BRIEF } from "./fake-deps";
import { connectTestDatabase } from "./harness";

// Started by run-tests.ts as a separate process. It works on a run and is killed, with no chance to clean up, at the given moment.
const [runId, step, moment] = process.argv.slice(2) as [string, RunStep, "start" | "saved" | "inside" | "candidate-saved"];
const die = () => { process.kill(process.pid, "SIGKILL"); return new Promise<never>(() => undefined); };

void (async () => {
  await connectTestDatabase();
  if (step === "render" && moment === "candidate-saved") {
    const collection = DocumentVersionModel.collection;
    const insertOne = collection.insertOne.bind(collection);
    collection.insertOne = async (document, options) => {
      const inserted = await insertOne(document, options);
      if (String(document.runId) === runId && document.status === "candidate") await die();
      return inserted;
    };
  }
  const reply = (purpose: string, value: object) => () => (moment === "inside" && step === purpose ? die() : value);
  const { deps } = fakeDeps(
    { brief: reply("brief", STYLE_BRIEF), content: reply("content", {}), design: reply("design", { style: { accent: "#7a3b1d" } }), review: reply("review", GOOD_REVIEW) },
    { onStep: async (at, phase) => { if (at === step && phase === moment) await die(); } },
  );
  const render = deps.render;
  deps.render = async (request) => { const result = await render(request); if (moment === "inside" && step === "render") await die(); return result; };
  await advanceRun(runId, deps);
  process.exit(0);
})();
