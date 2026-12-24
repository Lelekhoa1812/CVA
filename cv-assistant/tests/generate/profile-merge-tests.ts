import assert from "node:assert/strict";
import { compareScalars, newJobs, newProjects, profileScalars } from "../../src/lib/profile-merge";

const { fill, differ } = compareScalars({ name: "Ana Old", email: "a@old.example", phone: "", school: "Uni  of X" }, { name: "Ana New", email: "a@old.example", phone: "0400", school: "uni of x" });
assert.deepEqual(fill, { phone: "0400" }, "an empty field is filled");
assert.deepEqual(differ.map((item) => [item.field, item.current, item.incoming]), [["name", "Ana Old", "Ana New"]], "a different name is offered, never dropped without a word");
const mine = [{ companyName: "Acme Pty Ltd", role: "Officer", timeFrom: "Jan 2019" }];
assert.equal(newJobs(mine, [{ companyName: "ACME Pty. Ltd.", role: "officer", timeFrom: "2019" }]).length, 0, "the same job is not added twice");
assert.equal(newJobs(mine, [{ companyName: "Acme Pty Ltd", role: "Officer", timeFrom: "2023" }]).length, 1, "a second spell is another job");
assert.equal(newJobs(mine, [{ companyName: "Acme Pty Ltd", role: "Manager", timeFrom: "2019" }]).length, 1);
assert.deepEqual(newProjects([{ name: "Site" }], [{ name: "site" }, { name: "App" }, { name: "" }]).length, 2);
const legacy = { name: "  Ana C.  ", major: "", phone: null };
const hydrated = profileScalars(legacy);
assert.equal(hydrated.name, legacy.name, "hydration preserves existing text");
assert.equal(hydrated.major, "", "a stored blank remains blank");
assert.equal(hydrated.school, "", "an omitted field has a controlled value for undo");
assert.equal(hydrated.phone, "", "a legacy null has a controlled value");
assert.equal(Object.hasOwn(legacy, "school"), false, "hydration does not change the original profile");
console.log("PASS profile import merge");
