# Synthetic proof-error publication probe

This offline probe tests the real document worker and rendered PDF with a synthetic profile and fake model responses. The profile says the person worked in hospitals and reported to the board. A fake writer adds work in finance and a monthly reporting frequency. In the first mode the fake proof returns an empty `added` string for each sentence, which the proof contract interprets as no addition. In the positive control it identifies the two unsupported phrases. Each mode runs three times. The probe searches the extracted PDF text for those two phrases; it does not validate every line, assert that the erroneous response should be accepted, or measure the behavior of a real model.

Start a disposable loopback MongoDB, install this project's dependencies and Chromium, then from `cv-assistant` run:

```sh
DOCUMENTS_TEST_MONGO_URI=mongodb://127.0.0.1:27099 node -r tsconfig-paths/register -r sucrase/register/ts evals/grounding-proof-probe.ts
```

The test harness rejects non-loopback MongoDB. The probe creates and drops a randomly named database and makes no live model calls. It fails if the worker does not publish, the proof call is skipped, or the positive control leaves either flagged addition in the PDF. The missed-addition observations are printed rather than asserted so that a future fix can change them.

On source `243a4ec`, the first mode printed both additions in 3/3 PDFs; the positive control printed neither in 3/3. This shows what happens under an intentionally wrong proof response, not its likelihood in production. The choice between conservative substitutions and review warnings remains with the owner.
