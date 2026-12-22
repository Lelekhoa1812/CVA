import assert from "node:assert/strict";
import { applyWants, mergeDesign } from "../../src/lib/documents/agent";
import { bindLayout, buildPage, LayoutError } from "../../src/lib/documents/bind";
import { leftOut } from "../../src/lib/documents/changes";
import { acceptStated, applyContentReply, contentReply, plainLetter, rebase, restoreCuts, trimContent } from "../../src/lib/documents/content";
import { buildSnapshot, contentHash, splitBullets, verbatimContent } from "../../src/lib/documents/facts";
import { checkBlock, checkContent, inventedFigures, inventedNames, inventedPurpose, repairContent, withoutPurpose } from "../../src/lib/documents/grounding";
import { parseInstruction, reorder } from "../../src/lib/documents/instruction";
import { similar } from "../../src/lib/documents/colour";
import { DEFAULT_ORDER, SEEDS, seedDesign, seedForLook } from "../../src/lib/documents/templates";
import { LONG, PRIYA } from "./people";
import { runSuite } from "./harness";

/** What the check says about one rewritten line, given one job description (and, for a letter, an advertisement). */
const officer = (description: string) => buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Officer", timeFrom: "2019", timeTo: "2022", description }] });
const check = (description: string, text: string, advert?: Parameters<typeof checkBlock>[2]) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, officer(description), advert)?.problem ?? null;
const wants = (message: string) => { const { maxPages, wants: read } = parseInstruction(message); return { ...(maxPages === undefined ? {} : { maxPages }), ...read }; };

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
  { name: "invented tools are caught inside other words, in lower case and at the start of a sentence", run: () => {
    for (const [source, rewrite] of [
      ["Built web pages in JavaScript.", "Built web pages in Java and JavaScript."], ["Built an API in Django.", "Built an API in Go and Django."], ["Gained the trust of clients.", "Built client tools in Rust."],
      ["Delivered excellent service.", "Delivered reports in Excel."], ["Reacted to incidents quickly.", "Built dashboards in React."], ["Ran the front desk.", "Kubernetes clusters administered for the front desk."],
      ["Ran the front desk.", "Ran the front desk and administered kubernetes."], ["Helped clients go live.", "Built services in Go."], ["Ran the desk.", "Ran analysis in R."], ["Ran the desk.", "Built dashboards in power bi."],
      ["Ran the desk.", "Ran the desk with a current first aid certificate."], ["Worked on behalf of clients to cut waste.", "Cut client waste by half."],
    ]) assert.ok(check(source, rewrite), rewrite);
  } },
  { name: "honest ways to write the same tool, name or title are not flagged", run: () => {
    for (const [source, rewrite] of [
      ["Built APIs in Node.js on AWS with PostgreSQL.", "Built an API in NodeJS on Amazon Web Services using SQL and Postgres."], ["Used excel and word for reports.", "Prepared reports in Excel and Microsoft Word."], ["Worked as RN on the ward.", "Registered Nurse on the ward."],
      ["Prepared the business activity statement.", "Prepared the BAS."], ["Used JS and k8s.", "Deployed JavaScript to Kubernetes."], ["Managed staff in Victoria.", "Managed Victorian staff."], ["React to incidents.", "Reacted to incidents."],
      ["Granted access to records. Led a team of five.", "Access to records granted. Teams of five led. Go live support given."], ["Nursed at St. Vincent's Hospital with Dr. Moss.", "Nursed at St Vincent's Hospital under Dr Moss."], ["Built C# and .NET apps.", "Built apps in .NET and C#."],
    ]) assert.equal(check(source, rewrite), null, rewrite);
  } },
  { name: "the same number written another way is not an invention", run: () => {
    for (const [source, rewrite] of [
      ["200 calls", "two hundred calls"], ["five hundred orders", "500 orders"], ["25 people", "twenty five people"], ["outside APIs", "third-party APIs"], ["cut by 50%", "cut by half"], ["halved errors", "cut errors by 50 per cent"], ["1 000 meals", "1,000 meals"], ["one team", "1 team"],
      ["two hundred and fifty beds", "250 beds"], ["$2.5m", "two and a half million dollars"], ["a third of staff", "33% of staff"], ["half a million units", "500,000 units"], ["doubled sales", "twice the sales"], ["quarterly reports", "a report each quarter"], ["in 2019 200 staff", "200 staff in 2019"],
    ]) assert.deepEqual(inventedFigures(source, rewrite), [], rewrite);
    for (const [source, rewrite] of [
      ["200 calls", "two thousand calls"], ["the first half of the year", "cut by 50%"], ["35 staff", "35% of staff"], ["quarterly reports", "cut costs by a quarter"], ["third-party apps", "a third of apps"], ["2 teams", "2x faster"], ["ran a team", "dozens of teams"],
    ]) assert.equal(inventedFigures(source, rewrite).length, 1, rewrite);
  } },
  { name: "cutting a purpose never leaves a broken sentence", run: () => {
    for (const text of ["Social worker dedicated to improving outcomes for families.", "Engineer with the ability to optimise slow systems.", "Rebuilt the monitoring, which led to improved uptime.", "Built a tool used to accelerate hiring.", "Nurse working to improve outcomes.", "Write care plans, improve processes and train staff."]) {
      assert.equal(withoutPurpose("Ran the desk.", text), text);
      assert.ok(check("Ran the desk.", text), `${text} goes back to the person's own words`);
    }
    assert.equal(withoutPurpose("", "Trained staff at St. Vincent's Hospital to improve safety. Ran the ward."), "Trained staff at St. Vincent's Hospital. Ran the ward.");
    const own = buildSnapshot({ ...PRIYA, profileSummary: "I am dedicated to better outcomes for families." });
    const draft = applyContentReply(verbatimContent("resume", own), own, contentReply.parse({ summary: "Engineer dedicated to improving outcomes for families." }));
    assert.equal(repairContent(draft, own, checkContent(draft, own)).content.summary?.text, own.summary);
  } },
  { name: "a refused request is never read as the opposite", run: () => {
    for (const [message, expected] of [
      ["Keep it on one page and don't remove the email", { maxPages: 1, showContacts: ["email"] }], ["please don’t hide my phone number", { showContacts: ["phone"] }], ["Don't make it two columns", { columns: 1 }], ["please do not use a sidebar", { columns: 1 }],
      ["one column, not two columns", { columns: 1 }], ["I don't want navy headings", { not: { accents: ["#1b2a4e"] } }], ["Don't use Georgia", { not: { bodyFonts: ["gelasio"], headingFonts: ["gelasio"] } }], ["please don't put education first", { not: { first: ["education"] } }],
      ["No longer than one page", { maxPages: 1 }], ["don't go over two pages", { maxPages: 2 }], ["Don't squeeze it onto one page", { maxPages: null }], ["don't put education before experience", { before: [["experience", "education"]] }],
      ["don't change the font, navy headings", { accent: "#1b2a4e", colourHeadings: true }], ["why not two columns", { columns: 2 }], ["Don't lose the navy headings", { accent: "#1b2a4e", colourHeadings: true }], ["Don't hide my phone and make it one page", { maxPages: 1, showContacts: ["phone"] }],
    ] as const) assert.deepEqual(wants(message), expected, message);
    const georgia = applyWants(seedDesign("chancery"), parseInstruction("Don't use Georgia").wants).params;
    assert.ok(georgia.bodyFont !== "gelasio" && georgia.headingFont !== "gelasio");
    assert.ok(!similar(applyWants(seedDesign("boardroom"), { not: { accents: ["#7a5a1e"] } }).params.accent, "#7a5a1e"));
    assert.equal(seedForLook("don't make it look like a magazine"), null);
  } },
  { name: "every contact detail in a list is hidden", run: () => {
    for (const [message, fields] of [
      ["Hide my phone and email", ["phone", "email"]], ["no phone or email", ["phone", "email"]], ["Remove my phone, email and LinkedIn", ["phone", "email", "linkedin"]], ["hide phone, photo and email", ["phone", "email"]], ["take my phone and email off", ["phone", "email"]],
      ["don't show my phone or email", ["phone", "email"]], ["remove my contact details", ["phone", "email", "linkedin", "website"]], ["I do not want my mobile number shown", ["phone"]], ["Remove the email marketing bullet", undefined],
    ] as const) assert.deepEqual(wants(message).hideContacts, fields, message);
    assert.equal(parseInstruction("hide phone, photo and email").simple, false, "the photo is still passed on");
  } },
  { name: "profile items that cannot be used are named, and the limits are generous", run: () => {
    const long = "Designing and delivering structured clinical training programs for rural and remote hospital teams";
    const full = buildSnapshot({ name: "A", skills: [long, ...Array.from({ length: 90 }, (_, i) => `Skill ${i}`)].join("\n"), experiences: Array.from({ length: 30 }, (_, i) => ({ companyName: `C${i}`, role: "R", timeTo: `${1990 + i}` })) });
    assert.deepEqual([full.skills.length, full.skills[0], full.experience.length, full.dropped], [91, long, 30, undefined]);
    const over = buildSnapshot({ name: "A", skills: `Wound care, ${"very ".repeat(40)}long`, experiences: [{ description: "Volunteered at the shelter for 3 years" }, ...Array.from({ length: 42 }, (_, i) => ({ companyName: `C${i}`, role: "R", timeTo: `${1970 + i}` }))] });
    assert.equal(over.experience.length, 40);
    assert.match(over.dropped!.join(" "), /One job has no title or employer.*Volunteered at the shelter.*oldest 2: "R at C1" and "R at C0".*one skill/);
  } },
  { name: "what the new wording leaves out is named", run: () => {
    const next = applyContentReply(base, facts, contentReply.parse({ experience: [{ id: "e1", bullets: ["Led the settlement rebuild."] }, { id: "e2", bullets: ["Reduced AWS spend by A$14,000 a month."] }], skills: [{ label: "", items: facts.skills.slice(0, 13) }] }));
    const notes = leftOut(null, next, facts).join(" ");
    assert.match(notes, /one job \(Graduate Developer at Kestrel Labs\) and one skill \(System design\)/);
    assert.match(notes, /has 11 lines .* used 6/);
    assert.deepEqual(leftOut({ content: base, facts }, base, facts), []);
  } },
  { name: "a letter does not claim what only the advertisement names", run: () => {
    const advert = { text: "We need Kubernetes, Salesforce, a CPA, SAP and python in Newcastle. A Diploma of Accounting helps.", job: "Accountant\nBHP" };
    for (const text of ["I hold a CPA and I have managed SAP and Kubernetes.", "I have built systems with Kubernetes and Salesforce.", "I managed SAP at BHP.", "As a CPA, I run audits.", "My Kubernetes experience would help you.", "Your role needs Kubernetes, and I have used it for years.", "I enjoy working with python.", "I managed freight in Newcastle.", "I have a Diploma of Accounting."]) assert.match(check("Ran the front desk.", text, advert) ?? "", /Only the advertisement/, text);
    for (const text of ["I am applying for the Accountant role at BHP.", "My experience suits BHP.", "The role asks for a CPA.", "Your team uses Kubernetes and SAP.", "I have not used Kubernetes, but I have run Docker for the desk.", "While Kubernetes is new to me, I run Docker.", "I would like to learn Salesforce.", "I ran the desk, and I would bring that care to BHP in Newcastle.", "I was drawn to your work in Newcastle."]) assert.equal(check("Ran Docker for the front desk.", text, advert), null, text);
    assert.match(check("Ran the front desk.", "I hold a CPA.", "BHP needs a CPA.") ?? "", /Only the advertisement/);
  } },
  { name: "a rewrite does not promote the person", run: () => {
    for (const [own, text] of [["Lead the afternoon shift for a 60 bed home.", "Managing 60 bed homes."], ["Helped with the database move.", "Led the database move."], ["Worked with a team of 5.", "Supervised a team of 5."], ["Medication management for 20 residents.", "Managed 20 residents."]]) assert.match(check(own, text) ?? "", /in charge/, text);
    for (const [own, text] of [["Lead the afternoon shift for a 60 bed home.", "Led the afternoon shift for a 60 bed home."], ["Medication management for 20 residents.", "Managed medication for 20 residents."], ["Ran the front desk.", "Managed the front desk."], ["Managed 4 staff.", "Led 4 staff."], ["Sold phones.", "Sold phones for a leading retailer."]]) assert.equal(check(own, text), null, text);
  } },
  { name: "one slip in a reply does not cost the rest of the wording", run: () => {
    const reply = contentReply.parse({ summary: "Nurse.", education: [{ id: "d1", school: "Anywhere" }, 7], experience: [{ id: "e1", bullets: ["Led.", { txt: 1 }], extra: 1 }, "e2"], skills: ["SQL", { label: null, items: ["SQL", 4] }], showLanguages: "yes", note: "n".repeat(900) });
    assert.deepEqual([reply.education, reply.experience?.length, reply.experience?.[0].bullets.length, reply.skills, reply.showLanguages, reply.note?.length], [["d1"], 1, 1, [{ label: "", items: ["SQL"] }], undefined, 400]);
    assert.throws(() => contentReply.parse({ note: "Sorry, I cannot help." }));
    assert.throws(() => contentReply.parse({ letter: { paragraphs: [] } }));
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
    const hospital = "Nursed on the surgical ward at St. Vincent's Hospital. Reported to Dr. Helen Moss on trials.";
    assert.deepEqual(splitBullets(hospital), ["Nursed on the surgical ward at St. Vincent's Hospital.", "Reported to Dr. Helen Moss on trials."]);
    const nurse = officer(hospital);
    const letter = { ...plainLetter(nurse, { jobTitle: "Nurse", company: "" }) };
    letter.letter!.paragraphs = [{ id: "l1", text: "I nursed at St. Vincent's Hospital. I led 12 nurses at St. Vincent's Hospital.", sourceIds: ["e1"], origin: "rewritten" }];
    assert.equal(repairContent(letter, nurse, checkContent(letter, nurse)).content.letter!.paragraphs[0].text, "I nursed at St. Vincent's Hospital.");
  } },
  { name: "light colours are darkened for text and the page carries no outside reference", run: async () => {
    const design = applyWants(seedDesign("harbour"), { accent: "#f2c230", colourHeadings: true });
    const { html } = await buildPage(design, base, facts);
    assert.match(html, /--on-accent:#1c2026/);
    assert.doesNotMatch(html.match(/--accent-text:(#\w+)/)![1], /f2c230/);
    assert.doesNotMatch(html.replace(/url\(data:font\/[^)]+\)/g, "").replace(/href="[^"]*"/g, ""), /url\(|https?:|<script/);
  } },
]);
