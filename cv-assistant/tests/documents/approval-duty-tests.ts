import assert from "node:assert/strict";
import { buildSnapshot } from "../../src/lib/documents/facts";
import { checkBlock } from "../../src/lib/documents/grounding";
import { runSuite } from "./harness";

const check = (source: string, text: string) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Northstar Clinic", role: "Analyst", description: source }] }));
void runSuite("approval duty", [
  { name: "an added approval action needs source support", run: () => {
    assert.ok(check("I trained 14 new receptionists in the booking system.", "I trained 14 new receptionists and approved their bookings."));
    assert.ok(check("I reviewed bookings; the manager approved bookings.", "I approved bookings."));
    assert.ok(check("I approved invoices.", "I approved bookings."));
    assert.ok(check("I did not approve bookings.", "I approved bookings."));
    assert.ok(check("I reviewed bookings but did not approve them.", "I approved bookings."));
    assert.ok(check("I reviewed bookings and the manager approved them.", "I approved bookings."));
    assert.ok(check("I reviewed bookings and invoices and approved them.", "I approved bookings."));
    const facts = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "I reviewed bookings." }, { companyName: "Second", role: "Analyst", timeFrom: "2020", description: "I approved bookings." }] });
    assert.ok(checkBlock({ id: "e1.1", text: "I approved bookings.", sourceIds: ["e1", "e2"], origin: "rewritten" }, facts));
  } },
  { name: "explicit approval, authorization and nonclaims remain", run: () => {
    assert.equal(check("I approved bookings.", "I approved bookings."), null);
    assert.equal(check("I authorized bookings.", "I approved bookings."), null);
    assert.equal(check("I signed off on bookings.", "I approved bookings."), null);
    assert.equal(check("Approved bookings.", "Approved bookings."), null);
    assert.equal(check("Reviewed and approved bookings.", "Approved bookings."), null);
    assert.equal(check("I reviewed bookings and approved them.", "I approved bookings."), null);
    assert.equal(check("I checked invoices and signed off on them.", "I authorized invoices."), null);
    assert.equal(check("The manager approved bookings.", "The manager approved bookings."), null);
    assert.equal(check("I reviewed bookings.", "I reviewed bookings."), null);
  } },
]);
