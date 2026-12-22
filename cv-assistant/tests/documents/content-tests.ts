import assert from "node:assert/strict";
import { applyWants, mergeDesign } from "../../src/lib/documents/agent";
import { bindLayout, buildPage, LayoutError } from "../../src/lib/documents/bind";
import { acceptStated, applyContentReply, contentReply, plainLetter, rebase, restoreCuts, trimContent } from "../../src/lib/documents/content";
import { buildSnapshot, contentHash, splitBullets, verbatimContent } from "../../src/lib/documents/facts";
import { checkBlock, checkContent, inventedFigures, inventedNames, inventedPurpose, repairContent, withoutPurpose } from "../../src/lib/documents/grounding";
import { parseInstruction, reorder } from "../../src/lib/documents/instruction";
import { similar } from "../../src/lib/documents/colour";
import { DEFAULT_ORDER, SEEDS, seedDesign, seedForLook } from "../../src/lib/documents/templates";
import { LONG, PRIYA } from "./people";
import { runSuite } from "./harness";

const facts = buildSnapshot(PRIYA);
const base = verbatimContent("resume", facts);

void runSuite("content", [
  { name: "a named colour replaces every starting colour that is not already it", run: () => {
    for (const seed of SEEDS) for (const [name, hex] of [["navy", "#1b2a4e"], ["burgundy", "#6d1f35"]]) {
      const accent = applyWants(seedDesign(seed.id), parseInstruction(`${name} headings`).wants).params.accent;
      assert.ok(accent === hex || similar(accent, hex), `${seed.id} ${name}`);
    }
    assert.ok(!similar("#0b6e4f", "#1b2a4e") && !similar("#7a3b1d", "#6d1f35") === !similar("#6d1f35", "#7a3b1d") && similar("#1f3a5f", "#1b2a4e"));
  } },
  { name: "the exact parts of a request are read by code", run: () => {
    const brief = parseInstruction("Make it one page, navy headings, Georgia, projects before experience");
    assert.equal(brief.simple, true);
    assert.equal(brief.maxPages, 1);
    assert.deepEqual([brief.wants.bodyFont, brief.wants.headingFont, brief.wants.colourHeadings], ["gelasio", "gelasio", true]);
    assert.ok(reorder(DEFAULT_ORDER, brief.wants).indexOf("projects") < reorder(DEFAULT_ORDER, brief.wants).indexOf("experience"));
    const other = parseInstruction("change the colour from navy to burgundy");
    assert.equal(other.wants.accent, "#6d1f35");
    assert.equal(parseInstruction("I led eight people at Acme, add that").simple, false);
    assert.equal(parseInstruction("two columns please").wants.columns, 2);
    assert.equal(parseInstruction("get rid of it, one column").wants.columns, 1);
    assert.equal(parseInstruction("hide my phone number").wants.hideContacts?.[0], "phone");
    assert.equal(parseInstruction("no page limit").maxPages, null);
    assert.equal(parseInstruction("undo").intent, "undo");
    assert.equal(parseInstruction("Make it warmer").simple, false);
  } },
  { name: "facts are printed from the profile exactly once, in order, as text", run: () => {
    const nasty = buildSnapshot({ ...PRIYA, name: `Priya <script>alert(1)</script> & "Co"`, experiences: [{ ...PRIYA.experiences[0], companyName: "<img src=x onerror=alert(1)>" }] });
    const { body } = bindLayout(seedDesign("harbour"), verbatimContent("resume", nasty), nasty);
    assert.doesNotMatch(body, /<script|<img/);
    assert.match(body, /&lt;img src=x/);
    const { expected } = bindLayout(seedDesign("ledger"), base, facts);
    for (const value of [facts.name, facts.email, facts.phone, ...facts.experience.flatMap((item) => [item.company, item.dates]), ...facts.projects.map((item) => item.name), facts.education[0].school]) assert.equal(expected.filter((item) => item.text === value).length, 1, value);
  } },
  { name: "links come only from safe profile fields", run: () => {
    const odd = buildSnapshot({ ...PRIYA, website: "javascript:alert(1)", linkedin: "data:text/html,x" });
    const { body } = bindLayout(seedDesign("harbour"), verbatimContent("resume", odd), odd);
    assert.doesNotMatch(body, /href="(javascript|data)/);
    assert.match(body, /href="mailto:priya/);
  } },
  { name: "a layout that forgets or repeats a placeholder is refused", run: () => {
    assert.throws(() => bindLayout({ ...seedDesign("harbour"), html: `<main class="page"><div data-slot="main"></div></main>` }, base, facts), LayoutError);
    assert.throws(() => bindLayout({ ...seedDesign("harbour"), html: `<main><h1 data-bind="name"></h1><h1 data-bind="name"></h1><p data-bind="headline"></p><a data-each="contact" data-bind="text"></a><div data-slot="main"></div></main>` }, base, facts), LayoutError);
    const ok = bindLayout({ ...seedDesign("harbour"), html: `<main><div data-slot="main"></div><h1 data-bind="name"></h1><p data-bind="headline"></p><p data-each="contact"><a data-bind="text" data-href="href"></a></p></main>` }, base, facts);
    assert.equal(ok.expected[ok.expected.length - 1].text, "priyaraman.example.com");
  } },
  { name: "every design prints the same facts and wording", run: () => {
    const words = (id: string) => bindLayout({ ...seedDesign(id), order: DEFAULT_ORDER }, base, facts).expected.map((item) => item.text).sort();
    const first = words(SEEDS[0].id);
    for (const seed of SEEDS) assert.deepEqual(words(seed.id), first, seed.id);
  } },
  { name: "invented figures are caught, including words and percentages", run: () => {
    assert.deepEqual(inventedFigures("Mentor three engineers", "Mentor 3 engineers"), []);
    assert.deepEqual(inventedFigures("Mentor three engineers", "Mentor five engineers"), ["5"]);
    assert.deepEqual(inventedFigures("Cut costs", "Cut costs by 40%"), ["40%"]);
    assert.deepEqual(inventedFigures("saved 40 hours", "saved 40%"), ["40%"]);
    assert.deepEqual(inventedFigures("handled 2 million updates", "handled 2,000,000 updates"), []);
    assert.deepEqual(inventedFigures("A$14,000 a month", "A$14k a month"), []);
    assert.deepEqual(inventedFigures("improved speed", "doubled speed"), ["doubled"]);
    assert.deepEqual(inventedFigures("twenty-five staff", "25 staff"), []);
    assert.deepEqual(inventedFigures("1 team", "12 teams"), ["12"]);
  } },
  { name: "invented names are caught without tripping on ordinary words", run: () => {
    const source = "Built the API in Node.js and Kafka for Freightwise. CI/CD on AWS.";
    assert.deepEqual(inventedNames(source, "Built the Freightwise API in Node.js with Kafka, using CI/CD on AWS."), []);
    assert.deepEqual(inventedNames(source, "Built the API in Kubernetes for Google."), ["Kubernetes", "Google"]);
    assert.deepEqual(inventedNames(source, "Designed APIs that staff rely on. Improved delivery."), []);
  } },
  { name: "a purpose the person never stated is cut or caught", run: () => {
    const source = "Ran weekly incident reviews. Moved deployments to Docker. Cut load time from 6 seconds to 2 seconds.";
    assert.equal(withoutPurpose(source, "Ran weekly incident reviews to improve system reliability and response."), "Ran weekly incident reviews.");
    assert.equal(withoutPurpose(source, "Moved all deployments to Docker, streamlining the release process."), "Moved all deployments to Docker.");
    const kept = "Ran reviews to improve reliability, then wrote reports.";
    assert.equal(withoutPurpose(source, kept), kept);
    assert.equal(inventedPurpose(source, kept).length, 1);
    assert.equal(withoutPurpose(`${source} Reviews improved reliability.`, "Ran weekly reviews to improve reliability."), "Ran weekly reviews to improve reliability.");
  } },
  { name: "a rewrite cannot carry a locked fact or an unknown id", run: () => {
    const reply = contentReply.parse({ experience: [{ id: "e1", company: "Google", role: "CEO", dates: "1999", bullets: [{ text: "Led the settlement rebuild in TypeScript.", sources: ["e1", "zz"] }] }, { id: "e99", bullets: ["Ran NASA"] }], skills: [{ label: "Expert", items: ["TypeScript", "Kubernetes", "typescript"] }] });
    const next = applyContentReply(base, facts, reply);
    assert.deepEqual(next.experience.map((item) => item.factId), ["e1"]);
    assert.deepEqual(next.skills, [{ label: "", items: ["TypeScript"] }]);
    assert.deepEqual(next.experience[0].bullets[0].sourceIds, ["e1"]);
    assert.doesNotMatch(JSON.stringify(next), /Google|CEO|1999|NASA|Kubernetes/);
    assert.ok(next.omitted.some((item) => item.what.includes("Freightwise")), "a job that was left out is recorded");
  } },
  { name: "wording that adds something goes back to the person's own words", run: () => {
    const reply = contentReply.parse({ experience: [{ id: "e2", bullets: [{ text: "Built the driver tracking API in Node.js, used by 500 drivers.", sources: ["e2"] }, { text: "Reduced AWS spend by A$14,000 a month.", sources: ["e2"] }] }] });
    const draft = applyContentReply(base, facts, reply);
    const problems = checkContent(draft, facts);
    assert.equal(problems.length, 1);
    assert.match(problems[0].problem, /500/);
    const { content, notes } = repairContent(draft, facts, problems);
    assert.match(content.experience[0].bullets[0].text, /^Built the driver tracking API in Node\.js and Kafka, handling 2 million/);
    assert.equal(content.experience[0].bullets[1].text, "Reduced AWS spend by A$14,000 a month.");
    assert.equal(notes.length, 1);
    assert.deepEqual(checkContent(content, facts), []);
  } },
  { name: "a letter may name the employer but not borrow the advertisement's figures", run: () => {
    const context = "Southern Rail Freight has 900 staff and needs Kubernetes.";
    const block = (text: string) => ({ id: "l1", text, sourceIds: ["e1"], origin: "rewritten" as const });
    assert.equal(checkBlock(block("I am applying to Southern Rail Freight."), facts, context), null);
    assert.ok(checkBlock(block("I have managed 900 staff."), facts, context));
    const letter = plainLetter(facts, { jobTitle: "Platform Engineer", company: "Southern Rail Freight" });
    letter.letter!.paragraphs = [block("I led the settlement rebuild. I managed 900 staff.")];
    const fixed = repairContent(letter, facts, checkContent(letter, facts, context), context);
    assert.equal(fixed.content.letter!.paragraphs[0].text, "I led the settlement rebuild.");
  } },
  { name: "facts stated in chat count only when the person really wrote them", run: () => {
    const next = acceptStated(facts, "Please add that I led eight people at Harbourline.", ["I led eight people at Harbourline", "I won an award in 2024"]);
    assert.deepEqual(next.stated.map((item) => item.text), ["I led eight people at Harbourline"]);
    const block = { id: "e1.1", text: "Led 8 people.", sourceIds: ["e1", "m1"], origin: "stated" as const };
    assert.equal(checkBlock(block, next), null);
    assert.ok(checkBlock(block, facts));
  } },
  { name: "cutting to fit removes whole lines, says so, and can be undone exactly", run: () => {
    const long = buildSnapshot(LONG);
    const full = verbatimContent("resume", long);
    const cut = trimContent(full, long, 0.4);
    const twice = trimContent(cut, long, 0.3);
    const lines = new Set(full.experience.flatMap((item) => item.bullets.map((block) => block.text)));
    for (const block of twice.experience.flatMap((item) => item.bullets)) assert.ok(lines.has(block.text));
    assert.ok(twice.omitted.length > cut.omitted.length && cut.omitted.length > 5);
    assert.equal(twice.experience[0].bullets[0].text, full.experience[0].bullets[0].text);
    assert.equal(contentHash(restoreCuts(twice)), contentHash(full));
  } },
  { name: "a restyle leaves the content untouched", run: () => {
    const before = contentHash(base);
    assert.equal(seedForLook("like a page from a well set novel"), "chancery");
    assert.equal(seedForLook("make the headings teal"), null);
    const design = applyWants(mergeDesign(seedDesign("folio"), { seed: "ledger", accent: "#123456", columns: 2, labels: { experience: "Award-winning work", projects: "Selected projects" } }, parseInstruction("x")), parseInstruction("navy, two columns").wants);
    bindLayout(design, base, facts);
    assert.equal(contentHash(base), before);
    assert.deepEqual(design.labels, { projects: "Selected projects" });
    assert.equal(design.columns, 2);
  } },
  { name: "a new profile brings in changed jobs and keeps approved wording for the rest", run: () => {
    const reworded = structuredClone(base);
    reworded.experience[1].bullets[0].text = "Built the driver tracking API.";
    const latest = buildSnapshot({ ...PRIYA, phone: "0499 999 999", experiences: [{ companyName: "New Co", role: "Lead", timeFrom: "Jan 2025", timeTo: "Present", description: "Leads the team." }, ...PRIYA.experiences.map((item, i) => (i ? item : { ...item, timeTo: "Dec 2024" }))] });
    const next = rebase(reworded, facts, latest);
    assert.equal(next.experience.length, 4);
    assert.ok(next.experience.some((item) => item.bullets[0]?.text === "Built the driver tracking API."));
    assert.deepEqual(checkContent(next, latest), []);
  } },
  { name: "bullets are split without rewriting", run: () => {
    assert.deepEqual(splitBullets("- One thing\n  that wraps\n- Two"), ["One thing that wraps", "Two"]);
    assert.deepEqual(splitBullets("Did **this**. Then used Node.js for that."), ["Did this.", "Then used Node.js for that."]);
  } },
  { name: "light colours are darkened for text and the page carries no outside reference", run: async () => {
    const design = applyWants(seedDesign("harbour"), { accent: "#f2c230", colourHeadings: true });
    const { html } = await buildPage(design, base, facts);
    assert.match(html, /--on-accent:#1c2026/);
    assert.doesNotMatch(html.match(/--accent-text:(#\w+)/)![1], /f2c230/);
    assert.doesNotMatch(html.replace(/url\(data:font\/[^)]+\)/g, "").replace(/href="[^"]*"/g, ""), /url\(|https?:|<script/);
  } },
]);
