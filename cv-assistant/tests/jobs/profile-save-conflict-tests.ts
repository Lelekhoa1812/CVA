/** Merging a profile save that met a newer save from another tab. No database and no model. Run with `node -r tsconfig-paths/register -r sucrase/register/ts tests/jobs/profile-save-conflict-tests.ts`. */
import assert from "node:assert/strict";
import { canonicalJson, chooseConflictSide, mergeSavedProfile, type ConflictableProfile } from "../../src/lib/profile-save-conflict";

const job = (id: string, fields: Record<string, string> = {}) => ({ _id: id, companyName: "Acme", role: "Engineer", location: "", timeFrom: "2020", timeTo: "2021", description: "Built things", ...fields });
// A card stored without an _id, as older saves left it.
const legacy = (fields: Record<string, string> = {}) => ({ companyName: "Acme", role: "Engineer", location: "", timeFrom: "2020", timeTo: "2021", description: "Built things", ...fields });
const base = (): ConflictableProfile => ({ name: "Ann", major: "Nursing", school: "", email: "ann@example.com", workEmail: "", phone: "", experiences: [job("e1"), job("e2", { companyName: "Beta" })], projects: [{ _id: "p1", name: "Atlas", description: "Planner" }] });

{
  const b = base();
  const mine = { ...b, major: "Midwifery" };
  const saved = { ...b, email: "ann.lee@example.com" };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.major, "Midwifery", "a field only this page changed is kept");
  assert.equal(profile.email, "ann.lee@example.com", "a field only the other tab changed is taken");
  assert.deepEqual(conflicts, []);
  console.log("PASS changes to different fields in two tabs merge with no conflict");
}

{
  const b = base();
  const mine = { ...b, major: "Midwifery" };
  const saved = { ...b, major: "Paramedicine" };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.major, "Midwifery", "the page's version is kept until the person picks");
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].label, "Major");
  assert.equal(conflicts[0].mine, "Midwifery");
  assert.equal(conflicts[0].saved, "Paramedicine");
  const picked = chooseConflictSide(profile, conflicts[0], "saved");
  assert.equal(picked.major, "Paramedicine");
  assert.equal(picked.name, "Ann", "choosing one field leaves the rest alone");
  assert.equal(chooseConflictSide(picked, conflicts[0], "mine").major, "Midwifery");
  console.log("PASS the same field changed in two tabs is a conflict, shown with both values, and either can be picked");
}

{
  const b = base();
  const { conflicts, profile } = mergeSavedProfile(b, { ...b, phone: "0400" }, { ...b, phone: "0400" });
  assert.deepEqual(conflicts, [], "the same change made in both tabs is not a conflict");
  assert.equal(profile.phone, "0400");
  console.log("PASS the same edit in both tabs is not reported as a conflict");
}

{
  const b = base();
  const mine = { ...b, experiences: [job("e1", { role: "Senior Engineer", description: "Built more things" }), job("e2", { companyName: "Beta" })] };
  const saved = { ...b, experiences: [job("e1", { role: "Lead Engineer" }), job("e2", { companyName: "Beta" })] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(conflicts.length, 1, "only the field changed differently on both sides conflicts");
  assert.equal(conflicts[0].label, 'Job "Acme, Senior Engineer": Role', "the label names the card as the person sees it on this page");
  const role = profile.experiences.find((item) => item._id === "e1");
  assert.equal(role?.role, "Senior Engineer", "the page's role is kept until the person picks");
  assert.equal(role?.description, "Built more things", "this page's description edit is kept");
  const picked = chooseConflictSide(profile, conflicts[0], "saved");
  assert.equal(picked.experiences.find((item) => item._id === "e1")?.role, "Lead Engineer");
  assert.equal(picked.experiences.find((item) => item._id === "e1")?.description, "Built more things");
  console.log("PASS a job field edited differently in two tabs is a conflict, and the other fields of the job merge");
}

{
  const b = base();
  const mine = { ...b, experiences: [job("e1", { role: "Changed here" })] };
  const saved = { ...b, experiences: [job("e1", { description: "Changed there" })] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.deepEqual(conflicts, [], "edits to different fields of one job do not conflict");
  const merged = profile.experiences.find((item) => item._id === "e1");
  assert.deepEqual([merged?.role, merged?.description], ["Changed here", "Changed there"]);
  console.log("PASS edits to different fields of one job merge");
}

{
  const b = base();
  const mine = { ...b, projects: [{ _id: "p1", name: "Atlas", description: "Edited here" }] };
  const saved = { ...b, projects: [] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.projects.length, 1, "a project this page edited is not dropped because the other tab removed it");
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].saved, "Removed in the other tab");
  const removed = chooseConflictSide(profile, conflicts[0], "saved");
  assert.deepEqual(removed.projects, []);
  console.log("PASS a project edited here and removed in the other tab is kept and flagged");
}

{
  const b = base();
  const mine = { ...b, experiences: [job("e2", { companyName: "Beta" })] };
  const saved = { ...b };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.experiences.some((item) => item._id === "e1"), false, "a job removed here and not edited elsewhere stays removed");
  assert.deepEqual(conflicts, []);
  console.log("PASS a removal made on this page with no other change is not a conflict");
}

{
  const b = base();
  const mine = { ...b, experiences: [job("e2", { companyName: "Beta" })] };
  const saved = { ...b, experiences: [job("e1", { description: "Edited there" }), job("e2", { companyName: "Beta" })] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.experiences.some((item) => item._id === "e1"), false, "the removal on this page wins until the person picks");
  assert.equal(conflicts.length, 1);
  const restored = chooseConflictSide(profile, conflicts[0], "saved");
  assert.equal(restored.experiences.find((item) => item._id === "e1")?.description, "Edited there");
  console.log("PASS a job removed here and edited in the other tab is flagged and can be restored");
}

{
  const b = base();
  const newHere = { _clientId: "local-1", companyName: "Gamma", role: "Intern", location: "", timeFrom: "2024", timeTo: "2024", description: "Typed here" };
  const newThere = { _id: "p9", name: "Saved elsewhere", description: "Added in the other tab" };
  const mine = { ...b, experiences: [newHere, ...b.experiences] };
  const saved = { ...b, projects: [...b.projects, newThere] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.experiences[0], newHere, "a job added on this page is kept as it is");
  assert.ok(profile.projects.some((item) => item._id === "p9"), "a project added in the other tab appears");
  assert.deepEqual(conflicts, []);
  console.log("PASS new items on either side are kept");
}

{
  // Cards stored without an _id: the page's copy must be matched to its base copy, not kept next to the saved copy as a second card.
  const b = { ...base(), experiences: [legacy()], projects: [] };
  const mine = { ...b, experiences: [{ ...legacy({ role: "Lead" }), _clientId: "c1" }] };
  const saved = { ...b, experiences: [legacy({ description: "Edited there" })] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.experiences.length, 1, "a card without an _id is matched to its base copy, not duplicated");
  assert.equal(profile.experiences[0].role, "Lead", "this page's edit is kept");
  assert.equal(profile.experiences[0].description, "Edited there", "the other tab's edit is taken");
  assert.deepEqual(conflicts, []);
  console.log("PASS a card without an _id edited on this page and in the other tab merges into one card");
}

{
  const b = { ...base(), experiences: [legacy()], projects: [] };
  const mine = { ...b, experiences: [{ ...legacy(), _clientId: "c1" }], projects: [] };
  const saved = { ...b, experiences: [legacy()] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.experiences.length, 1, "an unchanged card without an _id is not duplicated");
  assert.deepEqual(conflicts, []);
  console.log("PASS an unchanged card without an _id is not duplicated");
}

{
  const b = { ...base(), experiences: [{ ...legacy(), _clientId: "base-1" }], projects: [] };
  const mine = { ...b, experiences: [{ ...legacy({ role: "Mine" }), _clientId: "base-1" }] };
  const saved = { ...b, experiences: [legacy({ role: "Theirs" })] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.equal(profile.experiences.length, 1, "a base copy that carries a _clientId is matched by it");
  assert.equal(conflicts.length, 1, "the same field changed differently is still a conflict");
  assert.equal(profile.experiences[0].role, "Mine");
  const picked = chooseConflictSide(profile, conflicts[0], "saved");
  assert.equal(picked.experiences.length, 1);
  assert.equal(picked.experiences[0].role, "Theirs", "picking the saved side changes that one card in place");
  console.log("PASS a card without an _id is matched by its _clientId, and a conflict on it can still be resolved");
}

{
  const b = { ...base(), experiences: [legacy()], projects: [] };
  const mine = { ...b, experiences: [] };
  const saved = { ...b, experiences: [legacy()] };
  const { profile, conflicts } = mergeSavedProfile(b, mine, saved);
  assert.deepEqual(profile.experiences, [], "a card without an _id removed on this page stays removed");
  assert.deepEqual(conflicts, []);
  console.log("PASS a card without an _id removed on this page is not brought back as a duplicate");
}

{
  assert.equal(canonicalJson({ a: 1, b: { c: "x", d: [1, 2] } }), canonicalJson({ b: { d: [1, 2], c: "x" }, a: 1 }));
  assert.notEqual(canonicalJson({ a: "1" }), canonicalJson({ a: 1 }));
  console.log("PASS profile snapshots compare equal whatever order their keys were added in");
}

console.log("profile save conflict: all passed");
