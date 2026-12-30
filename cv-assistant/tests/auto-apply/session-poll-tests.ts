import assert from "node:assert/strict";
import { isUnchanged, sessionEtag, SESSION_JOB_LIST_EXCLUDE, SESSION_JOB_LIST_SELECT, slimSessionForPoll } from "../../src/lib/auto-apply/session-poll";
import { nextPollDelay } from "../../src/components/auto-apply/poll-timing";

type TestCase = { name: string; run: () => void };

// Fields the Auto Apply job list reads (matches, apply and review steps). None may be dropped from the list.
const FIELDS_THE_LIST_READS = [
  "_id", "title", "company", "location", "source", "discoveredVia", "url", "applyUrl", "fitScore", "fitVerdict", "scoredBy",
  "fitReasons", "fitGaps", "status", "formSource", "ats", "missingAnswers", "lastError", "agent",
];

const tests: TestCase[] = [
  {
    name: "polls start at the base delay and back off while nothing changes, capped at 10 seconds",
    run: () => {
      assert.equal(nextPollDelay(0, 2500), 2500);
      assert.equal(nextPollDelay(2, 2500), 2500);
      assert.equal(nextPollDelay(3, 2500), 5000);
      assert.equal(nextPollDelay(6, 2500), 10000);
      assert.equal(nextPollDelay(60, 2500), 10000);
      assert.equal(nextPollDelay(0, 5000), 5000);
      assert.equal(nextPollDelay(-1, 2500), 2500);
    },
  },
  {
    name: "an If-None-Match header matches the ETag it was given, including lists and wildcards",
    run: () => {
      const etag = sessionEtag('{"a":1}');
      assert.equal(isUnchanged(etag, etag), true);
      assert.equal(isUnchanged(`"other", ${etag}`, etag), true);
      assert.equal(isUnchanged(`W/${etag}`, etag), true);
      assert.equal(isUnchanged("*", etag), true);
      assert.equal(isUnchanged('"other"', etag), false);
      assert.equal(isUnchanged(null, etag), false);
    },
  },
  {
    name: "the ETag changes with the body and stays the same for the same body",
    run: () => {
      assert.equal(sessionEtag('{"a":1}'), sessionEtag('{"a":1}'));
      assert.notEqual(sessionEtag('{"a":1}'), sessionEtag('{"a":2}'));
      assert.match(sessionEtag("x"), /^"[0-9a-f]{40}"$/);
    },
  },
  {
    name: "the job list keeps every field the Auto Apply page reads",
    run: () => {
      for (const field of FIELDS_THE_LIST_READS) {
        assert.equal(SESSION_JOB_LIST_EXCLUDE.includes(field as never), false, `${field} must stay in the list`);
      }
    },
  },
  {
    name: "the job list drops the long text fields and the unused counts",
    run: () => {
      for (const field of ["descriptionText", "requirements", "responsibilities", "snippet", "applicationStrategy", "questions", "agent.screenshot"]) {
        assert.ok(SESSION_JOB_LIST_SELECT.split(" ").includes(`-${field}`), `${field} should be excluded`);
      }
      assert.ok(SESSION_JOB_LIST_SELECT.startsWith("-"));
    },
  },
  {
    name: "the session copy drops preferences and ground-truth ids but keeps what the page reads",
    run: () => {
      const slim = slimSessionForPoll({
        _id: "s1", userId: "u1", __v: 0, prompt: "AI Engineer", mode: "ai_coaching", filters: { location: "Sydney" }, run: { phase: "idle" },
        preferences: { big: "x" }, selectedGroundTruthIds: ["a"], leadId: undefined, status: "review",
      });
      assert.equal("userId" in slim, false);
      assert.equal("preferences" in slim, false);
      assert.equal("selectedGroundTruthIds" in slim, false);
      assert.equal(slim._id, "s1");
      assert.equal(slim.prompt, "AI Engineer");
      assert.deepEqual(slim.filters, { location: "Sydney" });
      assert.equal(slim.run?.phase, "idle");
    },
  },
];

let failed = 0;
for (const test of tests) {
  try {
    test.run();
    console.log(`PASS ${test.name}`);
  } catch (error) {
    failed += 1;
    console.error(`FAIL ${test.name}`);
    console.error(error);
  }
}
if (failed) {
  console.error(`${failed} of ${tests.length} session poll tests failed.`);
  process.exit(1);
}
console.log(`${tests.length} session poll tests passed.`);
