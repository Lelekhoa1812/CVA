/** New job alerts against a disposable local database. The boards are a fake stream. Run with `npm run test:alerts`. */
import assert from "node:assert/strict";
import { call, person, runSuite, openDatabase } from "../cron/setup";
import { MAX_ALERTS, PAUSE_AFTER_DAYS } from "../../src/lib/search/alert-limits";
import type { JobSearchResult, SearchRequest, SearchStreamEvent } from "../../src/lib/search/types";

const DAY = 86_400_000;
const found = (key: string): JobSearchResult => ({ id: key, source: "seek", title: `Job ${key}`, company: "Acme", location: "Melbourne", postedText: "", snippet: "", listingUrl: `https://x.example/${key}`, applicationUrl: "", applicationUrlType: "unknown", searchQueryMatch: "strong", dedupeKey: key, duplicateGroupKey: key } as JobSearchResult);

async function main() {
  await openDatabase("c_alerts");
  const { defaultSearchRequest } = await import("../../src/lib/search/schema");
  const { runDueAlerts } = await import("../../src/lib/search/alerts");
  const { createPersistedSearchCampaign, recordSearchLead } = await import("../../src/lib/career/search-persistence");
  const { SearchCampaignModel } = await import("../../src/lib/models/SearchCampaign");
  const { JobLeadModel } = await import("../../src/lib/models/JobLead");
  const list = await import("../../src/app/api/searches/route");
  const one = await import("../../src/app/api/searches/[id]/route");
  const count = await import("../../src/app/api/searches/alerts/route");
  const fresh = await import("../../src/app/api/searches/new/route");
  const jobs = await import("../../src/app/api/jobs/route");
  await Promise.all([SearchCampaignModel.init(), JobLeadModel.init()]);
  const ann = await person("ann");
  const ben = await person("ben");
  type Who = typeof ann;

  let ran: string[] = [];
  /** Answers every search with these jobs. */
  const boards = (keys: string[], after?: (request: SearchRequest) => Promise<void> | void) => async function* (request: SearchRequest): AsyncGenerator<SearchStreamEvent> {
    ran.push(request.jobTitle);
    yield { type: "source-progress", source: "seek", status: "running", message: "", resultsFound: 0 } as unknown as SearchStreamEvent;
    for (const key of keys) yield { type: "result", result: found(key) } as SearchStreamEvent;
    yield { type: "source-progress", source: "seek", status: "complete", message: "", resultsFound: keys.length } as unknown as SearchStreamEvent;
    await after?.(request);
  };
  const run = (keys: string[], limit = 10, after?: (request: SearchRequest) => Promise<void> | void) => { ran = []; return runDueAlerts({ limit, until: Date.now() + 60_000, stream: boards(keys, after) as never }); };
  const search = async (who: Who, jobTitle: string, daysAgo = 2) => {
    const campaign = await createPersistedSearchCampaign(who.id, { ...defaultSearchRequest, jobTitle, location: "Melbourne", selectedSources: ["seek", "indeed"] } as never);
    await SearchCampaignModel.updateOne({ _id: campaign._id }, { $set: { startedAt: new Date(Date.now() - daysAgo * DAY) } });
    return String(campaign._id);
  };
  const turn = (who: Who, id: string, alert: unknown) => call(one.PATCH as never, who, { method: "PATCH", body: { alert }, id });
  const counted = async (who: Who) => (await call(count.GET as never, who)).json.count as number;
  const age = (id: string, set: object) => SearchCampaignModel.updateOne({ _id: id }, { $set: set });
  const reset = () => Promise.all([SearchCampaignModel.deleteMany({}), JobLeadModel.deleteMany({})]);

  await runSuite("alerts", [
    ["are off by default, and only switched-on searches are run", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await search(ann, "Nurse");
      assert.deepEqual((await call(list.GET as never, ann)).json.searches.map((item: { alert: unknown }) => item.alert), [null, null]);
      await run(["a"]);
      assert.deepEqual(ran, []);
      assert.equal((await turn(ann, id, true)).status, 200);
      await run(["a"]);
      assert.deepEqual(ran, ["Baker"]);
      assert.equal((await turn(ann, id, false)).status, 200);
      await age(id, { startedAt: new Date(0) });
      await run(["b"]);
      assert.deepEqual(ran, []);
      assert.equal(await counted(ann), 0);
    }],
    ["run at most once a day each, even when two sweeps overlap, and a bounded number per call", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await turn(ann, id, true);
      const both = await Promise.all([runDueAlerts({ limit: 3, until: Date.now() + 60_000, stream: boards(["a"]) as never }), run(["a"])]);
      assert.equal(both[0].checked + both[1].checked, 1);
      assert.equal((await run(["b"])).checked, 0, "not twice in a day");
      await age(id, { "alert.checkedAt": new Date(Date.now() - DAY - 1000) });
      assert.equal((await run(["b"])).checked, 1);
      for (const title of ["One", "Two", "Three"]) await turn(ann, await search(ann, title), true);
      assert.equal((await run([], 2)).checked, 2);
      assert.equal((await runDueAlerts({ limit: 3, until: Date.now() + 5_000, stream: boards([]) as never })).checked, 0, "no time left to start one");
      const recent = await search(ben, "Fresh", 0);
      await turn(ben, recent, true);
      ran = [];
      await run([]);
      assert.ok(!ran.includes("Fresh"), "a search made today is not run again today");
    }],
    ["keep only jobs no earlier search found, count them, and never put them in the tracker", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await recordSearchLead(ann.id, id, found("known"));
      await turn(ann, id, true);
      assert.deepEqual(await run(["known", "new1", "new2"]), { checked: 1, found: 2 });
      assert.equal(await counted(ann), 2);
      assert.equal((await call(list.GET as never, ann)).json.searches[0].alert.newCount, 2);
      assert.equal((await call(jobs.GET as never, ann)).json.jobs.length, 0, "not in the tracker");
      assert.equal(await SearchCampaignModel.countDocuments({ userId: ann.id }), 1, "a check is not another saved search");
      const [batch] = (await call(fresh.GET as never, ann)).json.searches;
      assert.deepEqual([batch.fresh, batch.jobs.map((job: JobSearchResult) => job.dedupeKey), batch.jobs[0].tracked, batch.quiet], [true, ["new2", "new1"], false, ["indeed"]]);
      const added = await call(jobs.POST as never, ann, { body: { leadKey: "new1", title: "Job new1", company: "Acme", url: "https://x.example/new1" } });
      assert.ok(added.status < 300);
      assert.deepEqual((await call(jobs.GET as never, ann)).json.jobs.map((job: { title: string }) => job.title), ["Job new1"], "tracking one is up to the person");
    }],
    ["clear when opened, except for a job that arrived in the meantime", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await turn(ann, id, true);
      await run(["a", "b"]);
      const [batch] = (await call(fresh.GET as never, ann)).json.searches;
      await age(id, { "alert.checkedAt": new Date(0) });
      await run(["c"]);
      assert.equal((await call(fresh.POST as never, ann, { body: { seen: [{ id, jobIds: batch.jobIds }] } })).status, 200);
      assert.equal(await counted(ann), 1);
      const [next] = (await call(fresh.GET as never, ann)).json.searches;
      assert.deepEqual(next.jobs.map((job: JobSearchResult) => job.dedupeKey), ["c"]);
      await call(fresh.POST as never, ann, { body: { seen: [{ id, jobIds: next.jobIds }] } });
      assert.equal(await counted(ann), 0);
      const [last] = (await call(fresh.GET as never, ann)).json.searches;
      assert.deepEqual([last.fresh, last.jobs.length], [false, 1], "the last batch is still there after a reload");
      assert.equal((await call(fresh.POST as never, ann, { body: { seen: [{ id: { $ne: null }, jobIds: [] }] } })).status, 400);
    }],
    ["belong to one person", async () => {
      await reset();
      const id = await search(ann, "Baker");
      assert.equal((await turn(ben, id, true)).status, 404);
      await turn(ann, id, true);
      await search(ben, "Baker");
      await recordSearchLead(ben.id, id, found("a"));
      await run(["a"]);
      assert.deepEqual([await counted(ann), await counted(ben)], [1, 0], "Ben having seen a job does not hide it from Ann");
      assert.deepEqual((await call(fresh.GET as never, ben)).json.searches, []);
      const { jobIds } = (await call(fresh.GET as never, ann)).json.searches[0];
      await call(fresh.POST as never, ben, { body: { seen: [{ id, jobIds }] } });
      await turn(ben, id, false);
      assert.equal(await counted(ann), 1, "Ben cannot clear or switch off Ann's");
      for (const handler of [list.GET, count.GET, fresh.GET]) assert.equal((await call(handler as never, null)).status, 401);
      assert.equal((await turn(ann, "nonsense", true)).status, 404);
      assert.equal((await turn(ann, id, "yes")).status, 400);
    }],
    ["pause after 30 days away, and start again on return", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await turn(ann, id, true);
      await age(id, { "alert.openedAt": new Date(Date.now() - (PAUSE_AFTER_DAYS - 1) * DAY) });
      assert.equal((await run([])).checked, 1, "29 days is not paused");
      await age(id, { "alert.checkedAt": new Date(0), "alert.openedAt": new Date(Date.now() - (PAUSE_AFTER_DAYS + 1) * DAY) });
      assert.equal((await run([])).checked, 0);
      await counted(ben);
      assert.equal((await run([])).checked, 0, "somebody else opening the app changes nothing");
      await counted(ann);
      assert.equal((await run([])).checked, 1);
    }],
    [`are limited to ${MAX_ALERTS} for each person, also when pressed at the same moment`, async () => {
      await reset();
      const ids: string[] = [];
      for (let i = 0; i < MAX_ALERTS + 3; i += 1) ids.push(await search(ann, `Role ${i}`));
      for (const id of ids.slice(0, MAX_ALERTS - 1)) await turn(ann, id, true);
      await Promise.all(ids.slice(MAX_ALERTS - 1).map((id) => turn(ann, id, true)));
      assert.ok((await SearchCampaignModel.countDocuments({ "alert.on": true })) <= MAX_ALERTS);
      for (const id of ids) await turn(ann, id, true);
      assert.equal(await SearchCampaignModel.countDocuments({ "alert.on": true }), MAX_ALERTS);
      const off = (await call(list.GET as never, ann)).json.searches.find((item: { alert: unknown }) => !item.alert);
      const refused = await turn(ann, off.id, true);
      assert.equal(refused.status, 409);
      assert.match(refused.json.error, /Switch one off first/);
    }],
    ["count the same terms as one search, listed once with its alert", async () => {
      await reset();
      const first = await search(ann, "Baker", 5);
      await turn(ann, first, true);
      const again = await search(ann, "baker", 1);
      const { searches } = (await call(list.GET as never, ann)).json;
      assert.equal(searches.length, 1);
      assert.deepEqual([searches[0].id, Boolean(searches[0].alert)], [again, true]);
      await turn(ann, again, true);
      assert.equal(await SearchCampaignModel.countDocuments({ "alert.on": true }), 1);
      await turn(ann, again, false);
      assert.equal(await SearchCampaignModel.countDocuments({ alert: { $exists: true } }), 0, "either row switches it off");
      await turn(ann, first, true);
      for (let i = 0; i < 65; i += 1) await search(ann, `Filler ${i % 9}`, 0);
      assert.equal((await call(list.GET as never, ann)).json.searches.filter((item: { alert: unknown }) => item.alert).length, 1, "an old search with an alert can still be switched off");
    }],
    ["a board cut off by the time limit is searched on the next pass, and not for ever", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await turn(ann, id, true);
      const asked: string[][] = [];
      /** SEEK answers; Indeed never does, so the run is cut off when its time runs out. */
      const hangsOnIndeed = (answering: string[]) => async function* (request: SearchRequest, options: { signal?: AbortSignal }): AsyncGenerator<SearchStreamEvent> {
        asked.push([...request.selectedSources]);
        for (const source of request.selectedSources) {
          if (answering.includes(source)) yield { type: "source-progress", source, status: "complete", message: "", resultsFound: 0, pagesScanned: 1 } as never;
        }
        await new Promise<void>((_, reject) => options.signal?.addEventListener("abort", () => reject(options.signal!.reason)));
      };
      const pass = (stream: unknown) => runDueAlerts({ limit: 10, until: Date.now() + 60_000, stream: stream as never, searchMs: 50 });
      const pending = async () => (await SearchCampaignModel.findById(id).lean())?.alert?.pending ?? [];

      assert.equal((await pass(hangsOnIndeed(["seek"]))).checked, 1);
      assert.deepEqual(await pending(), ["indeed"], "the unfinished board stays due");
      assert.equal((await pass(hangsOnIndeed(["seek"]))).checked, 1, "due again on the next pass, without waiting a day");
      assert.deepEqual(asked[1], ["indeed"], "only the unfinished board is searched again");
      assert.equal((await pass(hangsOnIndeed(["seek"]))).checked, 1);
      assert.equal((await pass(hangsOnIndeed(["seek"]))).checked, 1);
      assert.deepEqual(await pending(), [], "after three resumes it waits for its day, so a board that never answers cannot rerun for ever");
      assert.equal((await pass(hangsOnIndeed(["seek"]))).checked, 0);
    }],
    ["a board that answers on the next pass is cleared", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await turn(ann, id, true);
      const hangs = async function* (_request: SearchRequest, options: { signal?: AbortSignal }): AsyncGenerator<SearchStreamEvent> {
        yield { type: "source-progress", source: "seek", status: "complete", message: "", resultsFound: 0, pagesScanned: 1 } as never;
        await new Promise<void>((_, reject) => options.signal?.addEventListener("abort", () => reject(options.signal!.reason)));
      };
      const answers = async function* (request: SearchRequest): AsyncGenerator<SearchStreamEvent> {
        for (const source of request.selectedSources) yield { type: "source-progress", source, status: "complete", message: "", resultsFound: 0, pagesScanned: 1 } as never;
      };
      await runDueAlerts({ limit: 10, until: Date.now() + 60_000, stream: hangs as never, searchMs: 50 });
      assert.deepEqual((await SearchCampaignModel.findById(id).lean())?.alert?.pending, ["indeed"]);
      assert.equal((await runDueAlerts({ limit: 10, until: Date.now() + 60_000, stream: answers as never, searchMs: 50 })).checked, 1);
      assert.deepEqual((await SearchCampaignModel.findById(id).lean())?.alert?.pending ?? [], []);
      assert.equal((await runDueAlerts({ limit: 10, until: Date.now() + 60_000, stream: answers as never, searchMs: 50 })).checked, 0);
    }],
    ["a job found under its old apply-link key is not new, and a listing sharing that apply link stays separate", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await JobLeadModel.create({ userId: ann.id, dedupeKey: "https://ext.example/apply/1", listingUrl: "https://x.example/listing/1", title: "Job one", company: "Acme", location: "Melbourne", source: "seek", lifecycleState: "lead_found", campaignIds: [id] });
      const listed = { ...found("https://x.example/listing/1"), dedupeKey: "https://x.example/listing/1", listingUrl: "https://x.example/listing/1", applicationUrl: "https://ext.example/apply/1", applicationUrlType: "external" } as JobSearchResult;
      assert.equal((await recordSearchLead(ann.id, id, listed)).isNew, false, "same listing, detail page failed this time");
      const sibling = { ...found("sibling"), dedupeKey: "https://x.example/listing/2", listingUrl: "https://x.example/listing/2", applicationUrl: "https://ext.example/apply/1", applicationUrlType: "external" } as JobSearchResult;
      assert.equal((await recordSearchLead(ann.id, id, sibling)).isNew, true, "another listing with the same apply link is a new job");
      assert.equal(await JobLeadModel.countDocuments({ userId: ann.id }), 2);
    }],
    ["a lead stored with a tracked, slashed or fragmented listing URL is found again, in either form", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await JobLeadModel.create({ userId: ann.id, dedupeKey: "https://ext.example/apply/9", listingUrl: "https://x.example/listing/9/?utm_source=seek&refid=abc#top", title: "Job nine", company: "Acme", location: "Melbourne", source: "seek", lifecycleState: "lead_found", campaignIds: [id] });
      const canonical = { ...found("https://x.example/listing/9"), dedupeKey: "https://x.example/listing/9", listingUrl: "https://x.example/listing/9", applicationUrl: "https://ext.example/apply/9", applicationUrlType: "external" } as JobSearchResult;
      assert.equal((await recordSearchLead(ann.id, id, canonical)).isNew, false, "old raw row, new canonical result");
      await JobLeadModel.create({ userId: ann.id, dedupeKey: "https://x.example/listing/7", listingUrl: "https://x.example/listing/7", title: "Job seven", company: "Acme", location: "Melbourne", source: "seek", lifecycleState: "lead_found", campaignIds: [id] });
      const tracked = { ...found("https://x.example/listing/7/?utm_medium=email#apply"), dedupeKey: "https://x.example/listing/7/?utm_medium=email#apply", listingUrl: "https://x.example/listing/7/?utm_medium=email#apply", applicationUrl: "", applicationUrlType: "listing" } as JobSearchResult;
      assert.equal((await recordSearchLead(ann.id, id, tracked)).isNew, false, "new raw result, stored canonical row");
      const longer = { ...found("https://x.example/listing/90"), dedupeKey: "https://x.example/listing/90", listingUrl: "https://x.example/listing/90", applicationUrl: "", applicationUrlType: "listing" } as JobSearchResult;
      assert.equal((await recordSearchLead(ann.id, id, longer)).isNew, true, "listing 90 is not listing 9");
      assert.equal(await JobLeadModel.countDocuments({ userId: ann.id }), 3);
    }],
    ["keep what was found when the boards fail part way, and stop when switched off", async () => {
      await reset();
      const id = await search(ann, "Baker");
      await turn(ann, id, true);
      assert.deepEqual(await run(["a"], 1, () => { throw new Error("board down"); }), { checked: 1, found: 1 });
      assert.equal(await counted(ann), 1);
      await age(id, { "alert.checkedAt": new Date(0) });
      ran = [];
      await runDueAlerts({ limit: 1, until: Date.now() + 60_000, stream: (async function* () { yield { type: "result", result: found("b") }; await turn(ann, id, false); yield { type: "result", result: found("c") }; yield { type: "result", result: found("d") }; }) as never });
      assert.equal(await SearchCampaignModel.countDocuments({ alert: { $exists: true } }), 0);
      assert.equal(await JobLeadModel.countDocuments({ dedupeKey: "d" }), 0);
    }],
  ]);
}
main().catch((error) => { console.error(error); process.exit(1); });
