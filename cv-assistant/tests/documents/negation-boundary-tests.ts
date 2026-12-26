import assert from "node:assert/strict";
import { buildSnapshot } from "../../src/lib/documents/facts";
import { checkBlock } from "../../src/lib/documents/grounding";
import { runSuite } from "./harness";

const check = (source: string, text: string) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description: source }] }));
void runSuite("negation boundaries", [
  { name: "a separate positive action is not treated as negated", run: () => {
    assert.equal(check("The team never delivered the dashboard; I delivered the training.", "I delivered the training."), null);
    assert.equal(check("The team never delivered the dashboard and I delivered the training.", "I delivered the training."), null);
  } },
  { name: "the negative action still cannot become a positive claim", run: () => {
    assert.ok(check("I never delivered the dashboard; I delivered the training.", "I delivered the dashboard."));
    assert.ok(check("I never delivered the dashboard and never delivered the training.", "I delivered the training."));
    assert.ok(check("I never delivered the dashboard; never delivered the training.", "I delivered the training."));
    assert.ok(check("I did not deliver the dashboard; deliver the training.", "I delivered the training."));
  } },
]);
