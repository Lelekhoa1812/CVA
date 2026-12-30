/** Undo after a CV import reverses only what the import changed. No database and no model. Run with `node -r tsconfig-paths/register -r sucrase/register/ts tests/jobs/profile-import-undo-tests.ts`. */
import assert from "node:assert/strict";
import { applyImport, importChangeFrom, undoImport, type ImportableProfile } from "../../src/lib/profile-import-undo";

let nextId = 0;
const ids = () => `c${++nextId}`;
const empty = (): ImportableProfile => ({ name: "", major: "", school: "", email: "", phone: "", projects: [], experiences: [] });
const imported = {
  name: "Ann Lee",
  email: "ann@example.com",
  projects: [{ name: "Atlas", description: "Built a planner" }],
  experiences: [{ companyName: "Acme", role: "Engineer", timeFrom: "2020", timeTo: "2021", description: "Shipped the portal" }],
};

function importInto(before: ImportableProfile) {
  const after = applyImport(before, imported, { newId: ids, now: 1_700_000_000_000 });
  return { after, change: importChangeFrom(before, after) };
}

{
  const before = empty();
  const { after, change } = importInto(before);
  const undone = undoImport(after, change);
  assert.deepEqual({ ...undone, projects: [], experiences: [] }, { ...before, projects: [], experiences: [] });
  assert.deepEqual(undone.projects, []);
  assert.deepEqual(undone.experiences, []);
  console.log("PASS undo straight after an import puts back the profile as it was");
}

{
  const before = empty();
  const { after, change } = importInto(before);
  const edited = {
    ...after,
    phone: "0400 000 000",
    email: "ann.new@example.com",
    projects: after.projects.map((project) => ({ ...project })),
    experiences: after.experiences.map((job) => (job.companyName === "Acme" ? { ...job, description: "Shipped the portal and the app" } : job)),
  };
  const undone = undoImport(edited, change);
  assert.equal(undone.name, "", "an imported field the person did not change is cleared");
  assert.equal(undone.email, "ann.new@example.com", "a field edited after the import keeps the edit");
  assert.equal(undone.phone, "0400 000 000", "a field typed after the import is kept");
  assert.deepEqual(undone.projects, [], "an imported project nobody changed is removed");
  assert.equal(undone.experiences.length, 1, "an imported job the person edited is kept");
  assert.equal(undone.experiences[0].companyName, "");
  assert.equal(undone.experiences[0].description, "Shipped the portal and the app", "the person's description survives undo");
  console.log("PASS undo keeps later edits field by field and removes only untouched imported cards");
}

{
  const before = empty();
  const { after, change } = importInto(before);
  const withNewCard = { ...after, projects: [{ name: "Mine", description: "Typed later", _clientId: "mine" }, ...after.projects] };
  const undone = undoImport(withNewCard, change);
  assert.deepEqual(undone.projects.map((project) => project.name), ["Mine"], "a card added after the import is kept");
  assert.equal(undone.projects[0].description, "Typed later");
  console.log("PASS a card the person added after the import is kept by undo");
}

{
  const before = { ...empty(), school: "Monash", name: "Existing", experiences: [{ companyName: "Acme", role: "Engineer", timeFrom: "2020", timeTo: "2021", description: "Already here", _clientId: "old" }], projects: [] };
  const { after, change } = importInto(before);
  assert.equal(after.name, "Existing", "an import does not replace a name already in the profile");
  assert.equal(after.experiences.length, 1, "a job already in the profile is not added twice");
  assert.equal(change.experiences.length, 0);
  assert.equal("school" in change.filled || "name" in change.filled, false, "fields already filled are not recorded as the import's");
  const undone = undoImport(after, change);
  assert.deepEqual(undone.experiences, before.experiences, "undo leaves what was there before the import");
  assert.equal(undone.name, "Existing");
  assert.equal(undone.school, "Monash");
  console.log("PASS jobs and fields that were already there are left alone by import and by undo");
}

{
  const before = empty();
  const { after, change } = importInto(before);
  const once = undoImport(after, change);
  const twice = undoImport(once, change);
  assert.deepEqual(twice, once, "undoing again changes nothing");
  console.log("PASS undo is safe to repeat");
}

console.log("profile import undo: all passed");
