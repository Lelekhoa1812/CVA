// Offline synthetic evaluation. See evals/grounding-proof-probe.md before running.
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { connectTestDatabase } from "../tests/documents/harness";
import { fakeDeps, GOOD_REVIEW } from "../tests/documents/fake-deps";
import * as service from "../src/lib/documents/service";
import { advanceRun, bufferOf } from "../src/lib/documents/run";
import { readPdf } from "../src/lib/documents/pdf-read";
import { UserModel } from "../src/lib/models/User";
import { CareerDocumentModel } from "../src/lib/models/CareerDocument";
import { DocumentRunModel } from "../src/lib/models/DocumentRun";
import { DocumentVersionModel } from "../src/lib/models/DocumentVersion";

async function probe(markAdditions: boolean, repetition: number) {
  const id = new mongoose.Types.ObjectId();
  await UserModel.collection.insertOne({
    _id: id, username: `synthetic-${id}`, password: 'not-a-login',
    profile: { name: 'Test Person', experiences: [{ companyName: 'Example Health', role: 'Analyst', location: 'Sydney', timeFrom: '2020', timeTo: '2024', description: 'Worked in hospitals. Reported to the board.' }] },
  } as never);
  const userId = String(id);
  const created = await service.createDocument(userId, { kind: 'resume' });
  await advanceRun(created.runId, fakeDeps({}).deps);
  const { runId } = await service.startTurn(userId, created.id, 'Rewrite my summary');
  const fake = fakeDeps({
    brief: { intent: 'content', contentRequest: 'Rewrite the summary' },
    content: { summary: { text: 'Worked across health and finance. Reported monthly to the board.', sources: ['e1'] } },
    proof: { lines: [{ n: 1, added: markAdditions ? 'health and finance' : '' }, { n: 2, added: markAdditions ? 'monthly' : '' }] },
    design: {}, review: GOOD_REVIEW,
  });
  await advanceRun(runId, fake.deps);
  const { document } = await service.getDocument(userId, created.id);
  const version = await DocumentVersionModel.findById(document.currentVersionId).lean();
  if (!version?.pdf) throw new Error('No PDF was published');
  const pdf = (await readPdf(bufferOf(version.pdf))).pages.map((page) => page.text).join(' ');
  const turn = document.turns[document.turns.length - 1];
  return { mode: markAdditions ? 'proof-marks-additions' : 'proof-misses-additions', repetition, status: turn.status, proofCalled: fake.calls.includes('proof'), financeInPdf: pdf.includes('health and finance'), monthlyInPdf: pdf.includes('monthly') };
}

async function main() {
  // The harness rejects non-loopback MongoDB. A fresh random database is the only one dropped.
  process.env.DOCUMENTS_TEST_DB = `cva_grounding_eval_${randomUUID().replace(/-/g, '')}`;
  await connectTestDatabase();
  try {
    await Promise.all([CareerDocumentModel.init(), DocumentRunModel.init(), DocumentVersionModel.init()]);
    for (const mark of [false, true]) for (let i = 1; i <= 3; i += 1) {
      const result = await probe(mark, i);
      console.log(JSON.stringify(result));
      if (result.status !== 'done' || !result.proofCalled) throw new Error('The intended worker and proof path did not complete');
      if (mark && (result.financeInPdf || result.monthlyInPdf)) throw new Error('The positive control did not remove the marked additions');
    }
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
