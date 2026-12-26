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
    assert.ok(problem("The safety checklist was completed by the supervisor.", "I completed the safety checklist."));
    assert.ok(problem("The dashboard was completed by my supervisor.", "I completed the dashboard."));
    assert.ok(problem("The dashboard was completed for me by the supervisor.", "I completed the dashboard."));
    assert.ok(problem("The dashboard was not completed by the supervisor; I completed the report.", "I completed the dashboard."));
    assert.ok(problem("The report was completed by the supervisor.", "The report was completed for the supervisor."));
    assert.ok(problem("The report was completed for the supervisor.", "The report was completed by the supervisor."));
    assert.ok(problem("We delivered the dashboard together.", "I delivered the dashboard."));
  } },
  { name: "individual work is not reassigned to a team", run: () => {
    assert.ok(problem("I maintained the warehouse’s barcode scanners and replaced damaged units.", "The warehouse team maintained barcode scanners, and I replaced damaged units."));
    assert.ok(problem("I delivered the customer dashboard.", "The team delivered the customer dashboard."));
    assert.equal(problem("The team delivered the customer dashboard.", "The team delivered the customer dashboard."), null);
    assert.equal(problem("I maintained barcode scanners with the team.", "I maintained barcode scanners with the team."), null);
    assert.ok(problem("I worked with the warehouse team to maintain barcode scanners.", "The warehouse team maintained barcode scanners."));
    assert.ok(problem("I worked with the team to deliver the customer dashboard; I maintained training records.", "The team delivered the customer dashboard and maintained training records."));
    assert.equal(problem("The team delivered the customer dashboard and maintained training records.", "The team delivered the customer dashboard and maintained training records."), null);
    assert.ok(problem("I maintained the dashboard; the team delivered the training records.", "The team maintained the dashboard and delivered the training records."));
    assert.equal(problem("I worked with the warehouse team to maintain barcode scanners.", "I worked with the warehouse team to maintain barcode scanners."), null);
    assert.equal(problem("I maintained barcode scanners and the team maintained barcode scanners.", "The team maintained barcode scanners."), null);
    const two = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "I maintained barcode scanners." }, { companyName: "Second", role: "Analyst", timeFrom: "2020", description: "The team maintained barcode scanners." }] });
    assert.ok(checkBlock({ id: "e1.1", text: "The team maintained barcode scanners.", sourceIds: ["e1", "e2"], origin: "rewritten" }, two));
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
  { name: "coordinated personal actions keep their source actors", run: () => {
    assert.ok(problem("I reviewed vendor proposals; the director selected the supplier.", "I reviewed vendor proposals and selected the supplier."));
    assert.ok(problem("I trained new staff on the register; the team handled customer refunds.", "I trained new staff and handled customer refunds."));
    assert.ok(problem("My colleague tested the mobile app; I wrote the release notes.", "I tested the mobile app and wrote the release notes."));
    assert.equal(problem("I reviewed vendor proposals; the director selected the supplier.", "I reviewed vendor proposals and the director selected the supplier."), null);
    assert.equal(problem("The team handled customer refunds; I trained new staff.", "The team handled customer refunds and I trained new staff."), null);
    assert.equal(problem("I reviewed vendor proposals; the director selected the supplier; I selected the training vendor.", "I reviewed vendor proposals and selected the training vendor."), null);
  } },
  { name: "supported individual, team and helper wording is preserved", run: () => {
    assert.equal(problem("I delivered the dashboard in June.", "I delivered the dashboard in June."), null);
    assert.equal(problem("The safety checklist was completed by me.", "I completed the safety checklist."), null);
    assert.equal(problem("The dashboard was completed for the supervisor by me.", "I completed the dashboard."), null);
    assert.equal(problem("The dashboard was not completed by the supervisor; I completed the dashboard.", "I completed the dashboard."), null);
    assert.equal(problem("The safety checklist was completed for the supervisor.", "The safety checklist was completed for the supervisor."), null);
    assert.equal(problem("The report was completed by the supervisor.", "The report was completed by the supervisor."), null);
    assert.equal(problem("The supervisor completed the safety checklist; I completed the training plan.", "I completed the training plan."), null);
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
