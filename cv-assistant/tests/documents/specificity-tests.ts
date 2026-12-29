import assert from "node:assert/strict";
import { buildSnapshot, verbatimContent } from "../../src/lib/documents/facts";
import { checkBlock, checkContent, repairContent, sourceReplacement } from "../../src/lib/documents/grounding";
import { runSuite } from "./harness";

const facts = (description: string) => buildSnapshot({ name: "Test Person", experiences: [{ companyName: "Example", role: "Analyst", description }] });
const block = (text: string, sourceIds = ["e1"]) => ({ id: "e1.1", text, sourceIds, origin: "rewritten" as const });
const problem = (source: string, text: string) => checkBlock(block(text), facts(source));

void runSuite("specificity", [
  { name: "unsupported frequency and industry are refused", run: () => {
    assert.ok(problem("Worked in hospitals. Reported to the board.", "Worked across health and finance. Reported monthly to the board."));
    assert.ok(problem("Prepared reports for customers.", "Prepared monthly reports for customers."));
    assert.ok(problem("Served retail customers.", "Served customers in retail stores."));
  } },
  { name: "specifics supported by the same fact and straightforward paraphrases stay", run: () => {
    assert.equal(problem("Prepared monthly reports for customers.", "Prepared reports for customers each month."), null);
    assert.equal(problem("Ran fortnightly incident reviews.", "Ran incident reviews every fortnight."), null);
    assert.equal(problem("Ran fortnightly incident reviews.", "Ran incident reviews every two weeks."), null);
    assert.equal(problem("Ran fortnightly incident reviews.", "Ran incident reviews every 2 weeks."), null);
    assert.equal(problem("Prepared financial reports for clients.", "Prepared finance reports for clients."), null);
    assert.equal(problem("Supported teams at retail stores.", "Supported retail store teams."), null);
    assert.equal(problem("Mapped results in QGIS and wrote field notes.", "Wrote field notes and mapped results in QGIS."), null);
  } },
  { name: "a negated or unrelated detail is not evidence for a positive claim", run: () => {
    assert.ok(problem("Did not prepare monthly reports for customers.", "Prepared monthly reports for customers."));
    assert.ok(problem("Not certified in nursing.", "Certified in nursing."));
    assert.ok(problem("Did not manage staff.", "Managed staff."));
    assert.equal(problem("Did not manage staff.", "I did not manage staff."), null);
    assert.ok(problem("Ran monthly incident reviews.", "Ran incident reviews every two weeks."));
    assert.ok(problem("Ran fortnightly incident reviews.", "Ran incident reviews every two weeks for 2 managers."));
    assert.equal(problem("Not only managed staff but trained staff.", "Managed staff."), null);
    assert.ok(problem("Did not manage retail staff and managed finance staff.", "Did not manage finance staff."));
    const two = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "Prepared reports for customers." }, { companyName: "Second", role: "Developer", timeFrom: "2020", description: "Built tools for finance teams." }] });
    assert.ok(checkBlock(block("Prepared finance reports for customers.", ["e1", "e2"]), two));
    const separate = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "Prepared reports for customers." }, { companyName: "Second", role: "Developer", timeFrom: "2020", description: "Prepared finance tools for customers." }] });
    assert.ok(checkBlock({ id: "s", text: "Prepared finance reports for customers.", sourceIds: ["e1", "e2"], origin: "rewritten" }, separate));
    const cadence = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "Ran incident reviews." }, { companyName: "Second", role: "Developer", timeFrom: "2020", description: "Ran fortnightly security checks." }] });
    assert.ok(checkBlock({ id: "s", text: "Ran incident reviews every two weeks.", sourceIds: ["e1", "e2"], origin: "rewritten" }, cadence));
  } },
  { name: "an explicit event timing is not reversed or borrowed from unrelated work", run: () => {
    assert.ok(problem("Customer complaints fell by 18% during the first quarter after launch.", "Customer complaints fell by 18% in the first quarter before launch."));
    assert.ok(problem("Prepared reports before launch and celebrated after launch.", "Prepared reports after launch."));
    assert.ok(problem("Prepared reports before or after launch.", "Prepared reports after launch."));
    assert.ok(problem("Prepared reports before launch or after launch.", "Prepared reports after launch."));
    assert.ok(problem("Prepared reports before launch or after rollout.", "Prepared reports after rollout."));
    assert.ok(problem("Complaints fell after launch.", "Complaints fell after the launch and before the review."));
    assert.ok(problem("Prepared reports.", "Prepared reports before or after launch."));
    assert.ok(problem("Before launch complaints rose; after launch complaints fell.", "After launch complaints rose; before launch complaints fell."));
    assert.ok(problem("Before launch complaints rose; after launch complaints fell.", "Complaints rose after launch."));
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "Prepared reports." }, { companyName: "Second", role: "Developer", timeFrom: "2020", description: "Reviewed alerts after launch." }] });
    assert.ok(checkBlock({ id: "s", text: "Prepared reports after launch.", sourceIds: ["e1", "e2"], origin: "rewritten" }, own));
  } },
  { name: "a matching event relation and safe aliases stay", run: () => {
    assert.equal(problem("Prepared reports before launch.", "Prepared reports prior to the launch."), null);
    assert.equal(problem("Prepared reports after launch.", "Prepared reports following the launch."), null);
    assert.equal(problem("Prepared reports after launch.", "Prepared reports after launch."), null);
    assert.equal(problem("Customer complaints fell by 18% during the first quarter after launch.", "In the first quarter after launch, customer complaints decreased 18 percent."), null);
    assert.equal(problem("Prepared reports before and after launch.", "Prepared reports after launch."), null);
    assert.equal(problem("Prepared reports before or after launch.", "Prepared reports before or after launch."), null);
    assert.equal(problem("Prepared reports before launch or after launch.", "Prepared reports before launch or after launch."), null);
    assert.equal(problem("Followed guidelines and prepared reports.", "Following guidelines, prepared reports."), null);
    assert.equal(problem("Cared for customers.", "Looked after customers."), null);
    assert.equal(problem("Before launch complaints rose; after launch complaints fell.", "Before launch complaints rose; after launch complaints fell."), null);
  } },
  { name: "an uncertain generated summary returns to source wording and explains it", run: () => {
    const own = facts("Worked in hospitals. Reported to the board.");
    const draft = { ...verbatimContent("resume", own), summary: { id: "s", text: "Reported monthly to the board.", sourceIds: ["e1"], origin: "rewritten" as const } };
    const problems = checkContent(draft, own);
    assert.equal(problems.length, 1);
    const repaired = repairContent(draft, own, problems);
    assert.equal(repaired.content.summary?.text, "Reported to the board.");
    assert.equal(repaired.content.summary?.origin, "verbatim");
    assert.deepEqual(repaired.content.summary?.sourceIds, ["e1"]);
    assert.match(repaired.notes.join(" "), /profile wording/i);
  } },
  { name: "an ambiguous summary is not replaced by an arbitrary cited sentence", run: () => {
    const own = buildSnapshot({ name: "Test Person", experiences: [{ companyName: "First", role: "Analyst", timeFrom: "2024", description: "Prepared customer reports for sales." }, { companyName: "Second", role: "Analyst", timeFrom: "2020", description: "Prepared customer reports for logistics." }] });
    const draft = { ...verbatimContent("resume", own), summary: { id: "s", text: "Prepared customer reports monthly.", sourceIds: ["e1", "e2"], origin: "rewritten" as const } };
    const repaired = repairContent(draft, own, checkContent(draft, own));
    assert.equal(repaired.content.summary, null);
    assert.match(repaired.notes.join(" "), /left out the summary/i);
  } },
  { name: "a summary with no matching source wording is removed with an accurate explanation", run: () => {
    const own = facts("Arranged delivery routes.");
    const draft = { ...verbatimContent("resume", own), summary: { id: "s", text: "Managed monthly finance reports.", sourceIds: ["e1"], origin: "rewritten" as const } };
    const repaired = repairContent(draft, own, checkContent(draft, own));
    assert.equal(repaired.content.summary, null);
    assert.match(repaired.notes.join(" "), /left out the summary/i);
  } },
  { name: "two shared words are not enough to swap in a source sentence", run: () => {
    const own = facts("Ran monthly safety audits for customers at night.");
    const line = { id: "l1", text: "I ran monthly staff audits for the board.", sourceIds: ["e1"], origin: "rewritten" as const };
    assert.equal(sourceReplacement(line, own, line.text), "");
    assert.equal(sourceReplacement({ ...line, text: "I ran monthly safety audits for every customer." }, own, "I ran monthly safety audits for every customer."), "I ran monthly safety audits for customers at night.");
  } },
]);
