import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { setup } from "./harness";

async function main() {
  const { person, call, later, finish } = await setup("cva_duplicate_summary_probe");
  try {
    const load = createRequire(__filename);
    const ai = load("../../src/lib/ai") as { getModel: unknown };
    let calls = 0;
    ai.getModel = () => ({ generateContent: async () => { calls += 1; return { response: { text: () => "Synthetic summary" } }; } });
    const profile = await import("../../src/app/api/profile/route");
    {
      const item = { companyName: "Atlas", role: "Engineer", timeFrom: "2020", timeTo: "2021", description: "Built a dashboard", summary: "Existing summary" };
      const who = await person("experiencefallback", { experiences: [item] });
      const before = await call(profile.GET, who);
      const originalId = String(before.json.profile.experiences[0]._id);
      const saved = await call(profile.PUT, who, { method: "PUT", body: { experiences: [item, item], baseRevision: before.json.revision } });
      assert.equal(saved.status, 200);
      assert.equal(later.length, 1);
      await later.shift()!();
      const rows = (await call(profile.GET, who)).json.profile.experiences;
      assert.equal(new Set(rows.map((row: { _id: string }) => String(row._id))).size, 2);
      assert.equal(rows.filter((row: { _id: string }) => String(row._id) === originalId).length, 1);
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Existing summary").length, 1);
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Synthetic summary").length, 1);
      console.log("PASS experiences: ID-free duplicate claims an existing item only once");
    }
    {
      const item = { companyName: "Atlas", role: "Engineer", timeFrom: "2020", timeTo: "2021", description: "Built a dashboard", summary: "Keep explicit" };
      const who = await person("experiencereserved", { experiences: [item] });
      const before = await call(profile.GET, who);
      const explicit = before.json.profile.experiences[0];
      const saved = await call(profile.PUT, who, { method: "PUT", body: { experiences: [item, explicit], baseRevision: before.json.revision } });
      assert.equal(saved.status, 200);
      assert.equal(later.length, 1);
      await later.shift()!();
      const rows = (await call(profile.GET, who)).json.profile.experiences;
      assert.equal(new Set(rows.map((row: { _id: string }) => String(row._id))).size, 2);
      assert.equal(rows.find((row: { _id: string }) => String(row._id) === String(explicit._id))?.summary, "Keep explicit");
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Synthetic summary").length, 1);
      console.log("PASS experiences: later explicit ID is reserved from legacy fallback");
    }
    for (const field of ["projects", "experiences"] as const) {
      const item = field === "projects" ? { name: "Atlas", description: "Built a dashboard" } : { companyName: "Atlas", role: "Engineer", description: "Built a dashboard" };
      const who = await person(`preserveduplicate${field}`, { [field]: [{ ...item, summary: "Keep my summary" }, { ...item, summary: "" }] });
      const before = await call(profile.GET, who);
      const saved = await call(profile.PUT, who, { method: "PUT", body: { [field]: before.json.profile[field], baseRevision: before.json.revision } });
      assert.equal(saved.status, 200);
      assert.equal(later.length, 1);
      const beforeCalls = calls;
      await later.shift()!();
      assert.equal(calls - beforeCalls, 1);
      const rows = (await call(profile.GET, who)).json.profile[field];
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Keep my summary").length, 1);
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Synthetic summary").length, 1);
      console.log(`PASS ${field}: identical nonqueued item retains its existing summary`);
    }
    for (const field of ["projects", "experiences"] as const) {
      for (let index = 0; index < 3; index++) {
        const who = await person(`dup${field}${index}`);
        const before = await call(profile.GET, who);
        const item = field === "projects" ? { name: "Atlas", description: "Built a dashboard" } : { companyName: "Atlas", role: "Engineer", description: "Built a dashboard" };
        const saved = await call(profile.PUT, who, { method: "PUT", body: { [field]: [item, item], baseRevision: before.json.revision } });
        assert.equal(saved.status, 200);
        assert.equal(later.length, 1);
        const beforeCalls = calls;
        await later.shift()!();
        assert.equal(calls - beforeCalls, 1, "identical items share one model call");
        const rows = (await call(profile.GET, who)).json.profile[field];
        assert.equal(rows.length, 2);
        assert.notEqual(String(rows[0]._id), String(rows[1]._id));
        assert.deepEqual(rows.map((row: { summary: string }) => row.summary), ["Synthetic summary", "Synthetic summary"]);
        console.log(`PASS ${field} ${index + 1}/3: both distinct matching entries receive summaries`);
      }
    }
    for (const field of ["projects", "experiences"] as const) {
      const same = field === "projects" ? { name: "Atlas", description: "Built a dashboard", summary: "" } : { companyName: "Atlas", role: "Engineer", description: "Built a dashboard", summary: "" };
      const other = field === "projects" ? { name: "Boreal", description: "Made a report", summary: "Existing summary" } : { companyName: "Boreal", role: "Designer", description: "Made a report", summary: "Existing summary" };
      const who = await person(`distinct${field}`, { [field]: [same, same, other] });
      const before = await call(profile.GET, who);
      const saved = await call(profile.PUT, who, { method: "PUT", body: { [field]: before.json.profile[field], baseRevision: before.json.revision } });
      assert.equal(saved.status, 200);
      assert.equal(later.length, 1);
      await later.shift()!();
      const rows = (await call(profile.GET, who)).json.profile[field];
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Synthetic summary").length, 2);
      assert.equal(rows.filter((row: { summary: string }) => row.summary === "Existing summary").length, 1);
      console.log(`PASS ${field}: unmatched item retains its existing summary`);
    }
  } finally { await finish(); }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
