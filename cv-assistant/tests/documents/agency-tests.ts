import assert from "node:assert/strict";
import { buildSnapshot } from "../../src/lib/documents/facts";
import { checkBlock } from "../../src/lib/documents/grounding";
import { runSuite } from "./harness";

const facts = (description: string) => buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description }] });
const problem = (source: string, text: string) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, facts(source));

void runSuite("agency", [
  { name: "team and lead actions are not attributed to the individual", run: () => {
    assert.ok(problem("The team delivered the dashboard in June; I wrote its user guide.", "I delivered the dashboard in June and wrote its user guide."));
    assert.ok(problem("The project lead selected the vendor; I prepared the interviews.", "I selected the vendor and prepared the interviews."));
    assert.ok(problem("The dashboard was delivered by the team.", "I delivered the dashboard."));
    assert.ok(problem("We delivered the dashboard together.", "I delivered the dashboard."));
  } },
  { name: "assistance is not promoted to sole action", run: () => {
    assert.ok(problem("I helped the team deliver the dashboard.", "I delivered the dashboard."));
    assert.ok(problem("I did not deliver the dashboard; the team did.", "I delivered the dashboard."));
    assert.ok(problem("I helped the team deliver the dashboard.", "The team helped me deliver the dashboard."));
    assert.ok(problem("The team helped me deliver the dashboard.", "I helped the team deliver the dashboard."));
    assert.ok(problem("I assisted the project lead with vendor interviews; the lead made the final selection.", "I led the vendor interviews and made the final selection."));
    assert.ok(problem("I assisted the project lead with vendor interviews.", "I led the vendor interviews."));
    assert.ok(problem("The lead made the final selection.", "I made the final selection."));
  } },
  { name: "supported individual, team and helper wording is preserved", run: () => {
    assert.equal(problem("I delivered the dashboard in June.", "I delivered the dashboard in June."), null);
    assert.equal(problem("The team delivered the dashboard in June; I wrote its user guide.", "The team delivered the dashboard in June; I wrote its user guide."), null);
    assert.equal(problem("I helped the team deliver the dashboard.", "I helped the team deliver the dashboard."), null);
    assert.equal(problem("The team helped me deliver the dashboard.", "I delivered the dashboard."), null);
    assert.equal(problem("I delivered the dashboard to the team.", "I delivered the dashboard to the team."), null);
    assert.equal(problem("I assisted the project lead with vendor interviews; the lead made the final selection.", "I assisted the project lead with vendor interviews; the lead made the final selection."), null);
    assert.equal(problem("I led the vendor interviews; I made the final selection.", "I led the vendor interviews and made the final selection."), null);
  } },
  { name: "letters distinguish the applicant from a team", run: () => {
    const source = facts("The team delivered the dashboard; I wrote its user guide.");
    const letter = (text: string) => checkBlock({ id: "l1", text, sourceIds: ["e1"], origin: "rewritten" }, source, "Analyst vacancy");
    assert.ok(letter("I delivered the dashboard and wrote its user guide."));
    assert.equal(letter("The team delivered the dashboard; I wrote its user guide."), null);
    const helperSource = facts("I assisted the project lead with vendor interviews; the lead made the final selection.");
    assert.ok(checkBlock({ id: "l1", text: "I led the vendor interviews and made the final selection.", sourceIds: ["e1"], origin: "rewritten" }, helperSource, "Analyst vacancy"));
  } },
  { name: "a different object or different job does not transfer agency", run: () => {
    assert.equal(problem("The team delivered the dashboard; I delivered the training.", "I delivered the training."), null);
    assert.ok(problem("The team delivered the dashboard; I delivered the training.", "I delivered the dashboard."));
    assert.ok(problem("The team delivered the customer dashboard; I delivered customer training.", "I delivered the customer dashboard."));
    assert.equal(problem("The team delivered customer training; I delivered the customer dashboard.", "I delivered the customer dashboard."), null);
    const two = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "The team delivered the dashboard." }, { companyName: "Second", role: "Engineer", timeFrom: "2020", description: "I delivered the dashboard." }] });
    assert.ok(checkBlock({ id: "e1.1", text: "I delivered the dashboard.", sourceIds: ["e1", "e2"], origin: "rewritten" }, two));
  } },
]);
