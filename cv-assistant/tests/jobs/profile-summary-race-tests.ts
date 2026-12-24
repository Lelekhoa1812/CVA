import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { setup } from "./harness";

async function main() {
  const { person, call, later, finish } = await setup("cva_summary_race_probe");
  try {
    const load = createRequire(__filename);
    const ai = load("../../src/lib/ai") as { getModel: unknown };
    ai.getModel = () => ({ generateContent: async () => ({ response: { text: () => "First description summary" } }) });
    const profile = await import("../../src/app/api/profile/route");
    const { UserModel } = await import("../../src/lib/models/User");
    const original = UserModel.updateOne.bind(UserModel);
    const cases = [
      { field: "projects", key: "name", replacement: "New name" },
      { field: "projects", key: "description", replacement: "Second description" },
      { field: "experiences", key: "companyName", replacement: "New employer" },
      { field: "experiences", key: "role", replacement: "New role" },
      { field: "experiences", key: "location", replacement: "New location" },
      { field: "experiences", key: "timeFrom", replacement: "2019" },
      { field: "experiences", key: "timeTo", replacement: "2022" },
      { field: "experiences", key: "description", replacement: "Second description" },
    ];
    for (const [index, { field, key, replacement }] of cases.entries()) {
      const initialItem = field === "projects"
        ? { name: "Atlas", description: "Initial description", summary: "Initial summary" }
        : { companyName: "Atlas", role: "Engineer", location: "Sydney", timeFrom: "2020", timeTo: "2021", description: "Initial description", summary: "Initial summary" };
      const who = await person(`summaryrace${index}`, { [field]: [initialItem] });
      const initial = await call(profile.GET, who);
      const item = initial.json.profile[field][0];
      const first = await call(profile.PUT, who, { method: "PUT", body: { [field]: [{ ...item, description: "First description" }], baseRevision: initial.json.revision } });
      assert.equal(first.status, 200);
      assert.equal(later.length, 1);
      let intercepted = false;
      UserModel.updateOne = (async (...args: Parameters<typeof UserModel.updateOne>) => {
        if (!intercepted && JSON.stringify(args[1]).includes(".summary")) {
          intercepted = true;
          const current = await call(profile.GET, who);
          const changed = await call(profile.PUT, who, { method: "PUT", body: { [field]: [{ ...current.json.profile[field][0], [key]: replacement }], baseRevision: current.json.revision } });
          assert.equal(changed.status, 200);
        }
        return original(...args);
      }) as typeof UserModel.updateOne;
      await later.shift()!();
      UserModel.updateOne = original as typeof UserModel.updateOne;
      const saved = (await call(profile.GET, who)).json.profile[field][0];
      assert.equal(saved[key], replacement);
      assert.notEqual(saved.summary, "First description summary", `${field} ${key}`);
      assert.equal(intercepted, true);
      later.splice(0);
      console.log(`PASS ${field} ${key}: old summary is refused after the source changes`);
    }
    const stable = await person("stable", { projects: [{ name: "Atlas", description: "Initial description", summary: "Initial summary" }] });
    const start = await call(profile.GET, stable);
    const saved = await call(profile.PUT, stable, { method: "PUT", body: { projects: [{ ...start.json.profile.projects[0], description: "First description" }], baseRevision: start.json.revision } });
    assert.equal(saved.status, 200);
    assert.equal(later.length, 1);
    await later.shift()!();
    assert.equal((await call(profile.GET, stable)).json.profile.projects[0].summary, "First description summary");
    console.log("PASS unchanged source receives its generated summary");
  } finally { await finish(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
