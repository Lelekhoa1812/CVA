import assert from "node:assert/strict";
import { applyWants, checkWording, keepUnnamed, mergeStyle, onlyWording, startingDesign } from "../../src/lib/documents/agent";
import { applyQuality, balanceColumns, fillPhoto, findBlock, hasSideColumns, orderSections, places, readLayout, completeLayout, withoutEmpty } from "../../src/lib/documents/layout";
import { checkAsk, keepNotes, WANTS_STATS, keepArrangement, keptAsks, lostAsks, moveSection, nameColours, newAsks, strayed, verifyStats } from "../../src/lib/documents/planner";
import { alreadySo, composeReply, onTheirWord } from "../../src/lib/documents/run";
import { bindLayout, buildPage, LayoutError } from "../../src/lib/documents/bind";
import { describeChanges, leftOut } from "../../src/lib/documents/changes";
import { acceptStated, putBack, shortenFor, applyContentReply, bodyWords, contentReply, LEAST_WORDS, withoutNotes, keepPresent, keepTense, withoutEcho, plainLetter, rebase, restoreCuts, trimContent, askedToKeep, withEverything, rememberMissingLines, uncoveredLines } from "../../src/lib/documents/content";
import { buildSnapshot, contentHash, languagesOf, splitBullets, verbatimContent } from "../../src/lib/documents/facts";
import { checkBlock, checkContent, inventedFigures, inventedNames, inventedPurpose, repairContent, untold, withoutPurpose } from "../../src/lib/documents/grounding";
import { goingBack, readShorter, parseInstruction, reorder } from "../../src/lib/documents/instruction";
import { checkPatterns, checkPicture } from "../../src/lib/documents/checks";
import { readLenientJson } from "../../src/lib/documents/lenient-json";
import { fillFor, sameFamily, similar } from "../../src/lib/documents/colour";
import type { ContentDoc } from "../../src/lib/documents/types";
import { DEFAULT_ORDER, SEEDS, seedDesign, seedForLook } from "../../src/lib/documents/templates";
import { LONG, PRIYA } from "./people";
import { runSuite } from "./harness";

/** What the check says about one rewritten line, given one job description (and, for a letter, an advertisement). */
const officer = (description: string) => buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Officer", timeFrom: "2019", timeTo: "2022", description }] });
/** Two plain columns, a sidebar and one wide column: the arrangements a section can be moved in. */
const laid = (rows: unknown[]) => completeLayout(readLayout({ rows }, "resume").layout!, "resume", ["name", "contact", "summary", "experience", "projects", "skills", "education"]);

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
    assert.equal(parseInstruction("Make it ATS friendly").wants.quality, "ats-plain");
    assert.equal(parseInstruction("Make it ATS friendly").wants.columns, 1);
    assert.equal(parseInstruction("Harvard style").wants.quality, "harvard-formal");
    assert.equal(parseInstruction("Make it ATS friendly").simple, true);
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
  { name: "a long contact, employer, role, place, school or project name is kept whole, up to what the profile accepts", run: () => {
    const x = (n: number) => "x".repeat(n);
    const email = `${x(300)}@example.com`;
    const site = `https://${x(300)}.example.com/`;
    const facts = buildSnapshot({ name: "A", email, website: site, linkedin: site, school: `${x(450)} University`, major: `${x(450)} Degree`, studyPeriod: `${x(300)} 2014`, experiences: [{ companyName: `${x(480)} Ltd`, role: `${x(480)} Lead`, location: `${x(480)} City`, timeFrom: `${x(300)} 2018`, timeTo: `${x(300)} 2020` }], projects: [{ name: `${x(450)} Project`, description: "Did it." }] });
    assert.equal(facts.email, email);
    assert.equal(facts.website, site);
    assert.equal(facts.linkedin, site);
    assert.equal(facts.education[0].school, `${x(450)} University`);
    assert.equal(facts.education[0].qualification, `${x(450)} Degree`);
    assert.equal(facts.education[0].dates, `${x(300)} 2014`);
    assert.equal(facts.experience[0].company, `${x(480)} Ltd`);
    assert.equal(facts.experience[0].role, `${x(480)} Lead`);
    assert.equal(facts.experience[0].location, `${x(480)} City`);
    assert.equal(facts.projects[0].name, `${x(450)} Project`);
    assert.equal(facts.dropped, undefined, JSON.stringify(facts.dropped));
  } },
  { name: "a value longer than the profile accepts is named as left out, never cut silently", run: () => {
    const facts = buildSnapshot({ name: "A", email: `${"y".repeat(600)}@example.com`, experiences: [{ companyName: `${"c".repeat(600)}`, role: "R", timeFrom: "2019" }] });
    assert.match(facts.dropped!.join(" "), /left out the end of your email and an employer/);
  } },
  { name: "a job with a start date and no end date reads Present, and no dates stay empty", run: () => {
    const facts = buildSnapshot({ name: "A", experiences: [
      { companyName: "One", role: "R", timeFrom: "Jan 2022", timeTo: "" },
      { companyName: "Two", role: "R", timeFrom: "", timeTo: "" },
      { companyName: "Three", role: "R", timeFrom: "", timeTo: "Dec 2023" },
      { companyName: "Four", role: "R", timeFrom: "Mar 2020", timeTo: "Present" },
    ] });
    // Jobs are sorted by recency, so each one is found by its employer.
    const dates = Object.fromEntries(facts.experience.map((item) => [item.company, item.dates]));
    assert.deepEqual(dates, { One: "Jan 2022 – Present", Two: "", Three: "Dec 2023", Four: "Mar 2020 – Present" });
  } },
  { name: "what the new wording leaves out is named", run: () => {
    const next = applyContentReply(base, facts, contentReply.parse({ experience: [{ id: "e1", bullets: ["Led the settlement rebuild."] }, { id: "e2", bullets: ["Reduced AWS spend by A$14,000 a month."] }], skills: [{ label: "", items: facts.skills.slice(0, 13) }] }));
    const notes = leftOut(null, next, facts).join(" ");
    assert.match(notes, /one job \(Graduate Developer at Kestrel Labs\) and one skill \(System design\)/);
    assert.match(notes, /has 11 lines .* used /);
    assert.ok(uncoveredLines(next, facts).length > 0, "a kept job that lost a source line is named");
    assert.ok(rememberMissingLines(next, facts).omitted.some((item) => item.reason === "relevance" && /Harbourline|Freightwise/.test(item.what)));
    assert.ok(rememberMissingLines(next, facts).omitted.some((item) => item.what === "System design"));
    const bare = rememberMissingLines({ ...base, skills: [], education: [], showLanguages: false, summary: null }, facts);
    assert.ok(bare.omitted.some((item) => item.what === "TypeScript") && bare.omitted.some((item) => /University of Technology Sydney/.test(item.what)) && bare.omitted.some((item) => item.what === "English (fluent)") && bare.omitted.some((item) => item.what === "your summary"));
    assert.equal(rememberMissingLines(bare, facts).omitted.filter((item) => item.what === "TypeScript").length, 1);
    assert.deepEqual(rememberMissingLines(base, facts).omitted.filter((item) => ["TypeScript", "your summary", "English (fluent)"].includes(item.what)), []);
    assert.deepEqual(rememberMissingLines({ ...base, skills: [{ label: "TypeScript", items: facts.skills.filter((item) => item !== "TypeScript") }] }, facts).omitted.filter((item) => item.what === "TypeScript"), []);
    assert.deepEqual(leftOut({ content: base, facts }, base, facts), []);
    const merged = structuredClone(base);
    merged.projects[0].bullets = [{ id: "p1.1", text: "Built an open source tide and swell alert service for a local surf club using TypeScript, Redis and a small React front end.", sourceIds: ["p1"], origin: "rewritten" }];
    assert.deepEqual(uncoveredLines(merged, facts), []);
    assert.deepEqual(leftOut(null, merged, facts), []);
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
    assert.match(fixed.notes.join(" "), /cut from one letter paragraph/i);
    const untouched = repairContent(letter, facts, [], context);
    assert.deepEqual(untouched.notes, []);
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
    const design = applyWants(mergeStyle(seedDesign("folio"), { style: { accent: "#123456" }, labels: { experience: "Award-winning work", projects: "Selected projects" } }, parseInstruction("x")), parseInstruction("navy, two columns").wants);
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
  { name: "the letter is never held at the foot of the page, a closing strip is", run: () => {
    const footed = (last: string[]) => completeLayout(readLayout({ rows: [{ blocks: ["name", "contact"] }, { foot: true, blocks: last }] }, "letter").layout!, "letter", ["name", "contact", "date", "recipient", "greeting", "body", "closing", "signature"]).rows.at(-1)!.foot;
    assert.equal(footed(["date", "recipient", "greeting", "body", "closing", "signature"]), undefined);
    assert.equal(completeLayout(readLayout({ rows: [{ blocks: ["name", "experience", "summary"] }, { foot: true, blocks: ["contact"] }] }, "resume").layout!, "resume", ["name", "contact", "summary", "experience"]).rows.at(-1)!.foot, true);
  } },
  { name: "a rejected line goes back to the original that shares its facts, not one that repeats a word", run: () => {
    const source = "- Managed the ward roster with the ward team and reported to the ward manager.\n- Cut API latency by caching SQL.";
    const own = { ...facts, experience: [{ ...facts.experience[0], id: "e1", source }], projects: [] };
    const draft: ContentDoc = { ...base, summary: null, projects: [], experience: [{ ...base.experience[0], factId: "e1", bullets: [{ id: "b1", text: "Reduced API and SQL latency for the ward.", sourceIds: ["e1"], origin: "rewritten" }] }] };
    const { content } = repairContent(draft, own, [{ blockId: "b1", text: draft.experience[0].bullets[0].text, problem: "unsupported" }]);
    assert.equal(content.experience[0].bullets[0].text, "Cut API latency by caching SQL.");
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
    const html = (await buildPage(design, base, facts)).html();
    assert.match(html, /--on-accent:#1c2026/);
    assert.doesNotMatch(html.match(/--accent-text:(#\w+)/)![1], /f2c230/);
    assert.doesNotMatch(html.replace(/url\(data:font\/[^)]+\)/g, "").replace(/href="[^"]*"/g, ""), /url\(|https?:|<script/);
  } },
  { name: "a page plan is read whatever shape a model gives it, and never loses a section", run: () => {
    const needed = ["name", "contact", "summary", "experience", "projects", "education", "skills", "languages"] as const;
    for (const plan of [
      { rows: [{ blocks: ["name", "skills", "skills", "body"] }] }, { rows: [{ columns: [{ width: "900", blocks: [{ type: "experience", style: "hologram", dates: 7 }] }, { blocks: [{ columns: [{ blocks: ["name"] }] }] }] }, "x", null] },
      { rows: [{ columns: [] }, { blocks: [{ type: "stats", items: "many" }, { type: "chart" }] }], shapes: [{ kind: "dragon" }, { kind: "circle", x: -1e9, w: 1e9 }], headings: { mark: "fire", size: 99 }, margins: { left: -50 } },
    ]) {
      const { layout } = readLayout(plan);
      assert.ok(layout);
      const types = places(completeLayout(layout, "resume", [...needed])).map(({ block }) => block.type as string);
      for (const type of needed) assert.equal(types.filter((item) => item === type).length, 1, `${type} in ${JSON.stringify(plan)}`);
      assert.ok(!types.includes("body"));
    }
    const forgot = completeLayout(readLayout({ rows: [{ blocks: ["name", "experience"] }] }).layout!, "resume", [...needed]);
    assert.ok(findBlock(forgot, "summary")!.index < findBlock(forgot, "experience")!.index);
    assert.equal(readLayout({ rows: "none" }).layout, null);
  } },
  { name: "key numbers must be the person's own", run: () => {
    const { layout } = readLayout({ rows: [{ blocks: [{ type: "stats", items: [{ value: "40%", label: "fewer failed releases" }, { value: "9,000", label: "staff" }, { value: "40%", label: "higher revenue" }] }] }] });
    const dropped = verifyStats(layout!, facts);
    assert.deepEqual(findBlock(layout!, "stats")!.block.items, [{ value: "40%", label: "fewer failed releases" }]);
    assert.equal(dropped.length, 2);
  } },
  { name: "what was asked for is checked on the plan, and one column is always obeyed", run: async () => {
    const plan = (value: object) => ({ ...startingDesign("resume", "ledger"), layout: readLayout(value).layout });
    const side = plan({ rows: [{ columns: [{ width: 60, fill: "accent", blocks: ["skills"] }, { blocks: ["name", { type: "experience", style: "timeline", dates: "margin" }] }] }] });
    assert.equal(checkAsk("navy sidebar on the right", side, null)?.ok, false);
    assert.equal(checkAsk("skills on the right", side, null)?.ok, false);
    assert.equal(checkAsk("skills on the left", side, null)?.ok, true);
    assert.equal(checkAsk("jobs on a vertical timeline", side, null)?.ok, true);
    assert.equal(checkAsk("skills as progress bars", side, null)?.never, true);
    assert.equal(checkAsk("no icons beside the contact details", side, null), null);
    assert.equal(hasSideColumns(side.layout!), true);
    assert.equal(hasSideColumns(applyWants(side, { columns: 1 }).layout!), false);
    const ats = applyWants(side, parseInstruction("ATS friendly").wants);
    assert.equal(hasSideColumns(ats.layout!), false);
    assert.equal(ats.layout!.quality?.profile, "ats-plain");
    assert.equal(ats.layout!.shapes.length, 0);
    assert.ok((ats.layout!.margins.top) >= 12.7 && ats.layout!.margins.left >= 12.7);
    const opened = applyWants(ats, parseInstruction("two columns please").wants);
    assert.equal(hasSideColumns(opened.layout!), true);
    assert.equal(opened.layout!.quality, undefined);
    const harvard = applyQuality(side.layout!, "harvard-formal", "resume", ["experience", "skills"]);
    assert.ok(harvard.margins.top >= 19.05 && harvard.margins.top === harvard.margins.left);
    const harvardOff = applyQuality({ ...side.layout!, quality: { profile: "harvard-formal", equalMargins: false, marginFloorMm: 19.05 } }, "harvard-formal", "resume", ["experience", "skills"]);
    assert.equal(harvardOff.quality?.equalMargins, true);
    assert.equal(harvardOff.margins.top, harvardOff.margins.left);
    const harvardDesign = { ...startingDesign("resume", "boardroom"), layout: applyQuality(startingDesign("resume", "boardroom").layout!, "harvard-formal", "resume", startingDesign("resume", "boardroom").order) };
    const harvardHtml = (await buildPage(harvardDesign, base, facts, 5)).html();
    const harvardPage = harvardHtml.match(/@page\{size:[^;]+;margin:([\d.]+)mm 0 ([\d.]+)mm/);
    assert.ok(harvardPage && Number(harvardPage[1]) >= 19.05 && Number(harvardPage[1]) === Number(harvardPage[2]), harvardPage?.slice(1).join(" "));
    assert.match(harvardHtml, new RegExp(`padding:[\\d.]+mm ${harvardPage![1]}mm`));
    const tagged = readLayout({ rows: [{ blocks: [{ type: "languages", style: "chips" }] }], quality: { profile: "ats-plain", marginFloorMm: 12.7 } }).layout!;
    assert.equal(findBlock(tagged, "languages")!.block.style, "chips");
    assert.equal(tagged.quality?.profile, "ats-plain");
    assert.equal(readLayout({ rows: [{ blocks: ["languages"] }], quality: { profile: "dragon" } }).layout!.quality, undefined);
    const chips = (await buildPage({ ...startingDesign("resume", "ledger"), layout: completeLayout(tagged, "resume", ["name", "languages"]) }, base, facts)).html();
    assert.match(chips, /class="chips"/);
    assert.match(chips, /English/);
    const squeezed = (await buildPage(ats, base, facts, 5)).html().match(/@page\{size:[^;]+;margin:([\d.]+)mm 0 ([\d.]+)mm/);
    assert.ok(squeezed && Number(squeezed[1]) >= 12.7 && Number(squeezed[2]) >= 12.7, squeezed?.slice(1).join(" "));
    const moved = applyWants(startingDesign("resume", "ledger"), parseInstruction("projects before experience").wants).layout!;
    assert.ok(findBlock(moved, "projects")!.index < findBlock(moved, "experience")!.index);
  } },
  { name: "a request that was not carried out is never reported as done", run: () => {
    const outcome = { creating: false, kind: "resume" as const, changes: [] as string[], met: [] as string[], unmet: [{ ask: "Skills on the right", why: "", part: false }], cannot: [], idea: "", styled: true, notes: [], cuts: 0, pageCount: 1, maxPages: null };
    const none = composeReply(outcome).reply;
    assert.match(none, /Nothing on the page changed.*could not get this onto the page: skills on the right/);
    assert.doesNotMatch(none, /Done/);
    assert.match(composeReply({ ...outcome, changes: ["Colour is now navy"] }).reply, /not in the way you asked/);
    assert.match(composeReply({ ...outcome, changes: ["Section names restyled", "Colour is now navy"], met: ["Navy section names"], unmet: [] }).reply, /^Done\. On the page now: navy section names\. Colour is now navy\./);
  } },
  { name: "a duty that only the advertisement describes is not told as the person's own", run: () => {
    const advert = { text: "You will mentor graduate engineers and coordinate vendor contract renewals. You will maintain the settlement service.", job: "Platform Engineer\nSouthern Rail" };
    const letter = (text: string) => checkBlock({ id: "l1", text, sourceIds: ["e1"], origin: "rewritten" }, officer("Maintained the settlement service in TypeScript."), advert)?.problem ?? null;
    assert.match(letter("At Acme I coordinated vendor contract renewals.") ?? "", /Only the advertisement mentions this duty/);
    assert.equal(letter("At Acme I maintained the settlement service."), null);
    assert.equal(letter("The role asks for someone to coordinate vendor contract renewals."), null);
    assert.equal(letter("I would like to coordinate vendor contract renewals."), null);
  } },
  { name: "a first resume keeps every job and project unless asked to be selective", run: () => {
    const short = applyContentReply(base, facts, contentReply.parse({ projects: [], experience: [{ id: facts.experience[1].id, bullets: [{ text: "Built things.", sources: [facts.experience[1].id] }] }] }));
    const whole = withEverything(short, facts);
    assert.deepEqual(whole.experience.map((item) => item.factId), facts.experience.map((item) => item.id));
    assert.equal(whole.projects.length, facts.projects.length);
    assert.equal(whole.experience[1].bullets.length, 1, "the new wording is kept");
    assert.deepEqual(whole.omitted, []);
  } },
  { name: "finished work stays in the past, and a project is told only under its own name", run: () => {
    const source = "Rebuilt the refund service. Reduced storage. Lead the rota. Carried out audits.";
    for (const [text, kept] of [["Rebuild the refund service.", "Rebuilt the refund service."], ["Reduce storage.", "Reduced storage."], ["Carry out audits.", "Carried out audits."], ["Lead the rota.", "Lead the rota."], ["Improved storage.", "Improved storage."]]) assert.equal(keepTense(source, text), kept);
    assert.equal(withoutEcho("Trained two new staff on the coffee machine, trained two new staff on the coffee machine."), "Trained two new staff on the coffee machine.");
    for (const text of ["Cut cost by 11%, stock by 11%, and waste by 11%.", "Led the team. Ran the rota.", "I grew sales, and I grew the team"]) assert.equal(withoutEcho(text), text);
    const two = buildSnapshot({ name: "Ana Test", projects: [{ name: "Tramline", description: "A tram notifier." }, { name: "Plotter Club", description: "A library for plotters." }] });
    const bullet = (id: string, text: string) => checkBlock({ id, text, sourceIds: ["p1", "p2"], origin: "rewritten" }, two)?.problem ?? null;
    assert.match(bullet("p1.2", "Created Plotter Club, a library for plotters.") ?? "", /only under its own name/);
    assert.equal(bullet("p2.1", "Created Plotter Club, a library for plotters."), null);
  } },
  { name: "a small change keeps the arrangement, and sections that stray are noticed", run: () => {
    const before = readLayout({ rows: [{ columns: [{ width: 60, fill: "accent", blocks: ["contact", "skills"] }, { blocks: ["name", "experience"] }] }] }).layout!;
    const after = readLayout({ rows: [{ columns: [{ blocks: ["name", "experience"] }, { width: 60, fill: "ink", blocks: [{ type: "contact", icons: true }, "skills"] }] }], shapes: [{ kind: "rect", colour: "accent", from: "top-right", x: 0, y: 0, w: 4, h: 297, on: "all" }] }).layout!;
    const bar = keepArrangement(before, after, "put a thin coloured bar down the right edge of every page");
    assert.equal(findBlock(bar, "skills")!.column, 0);
    assert.equal(bar.shapes.length, 1);
    assert.equal(findBlock(keepArrangement(before, after, "icons for my contact details"), "contact")!.block.icons, true);
    assert.equal(findBlock(keepArrangement(before, after, "move the skills to the right"), "skills")!.column, 1);
    assert.deepEqual(strayed(before, after, "move the skills to the right").sort(), ["contact", "experience", "name"]);
    assert.deepEqual(strayed(before, after, "a completely different layout"), []);
    const page = { ...startingDesign("resume", "ledger"), layout: before, asks: ["skills on the left"] };
    assert.deepEqual(lostAsks(page, { ...page, layout: after }, ["gold headings"]), ["skills on the left"]);
    assert.deepEqual(lostAsks(page, { ...page, layout: after }, ["move the skills to the right"]), [], "a newer wish replaces it");
  } },
  { name: "moving one section is done exactly, and nothing else moves", run: () => {
    const side = laid([{ columns: [{ width: 60, fill: "accent", blocks: ["contact", "skills"] }, { blocks: ["name", "summary", "experience", "projects", "education"] }] }]);
    const type = (layout: ReturnType<typeof laid>, section: string) => { const at = findBlock(layout, section as "skills")!; return [at.row, at.column]; };
    const moved = moveSection(side, ["move skills from left sidebar to right column"])!;
    assert.deepEqual([type(moved, "skills"), type(moved, "contact"), type(moved, "experience")], [[0, 1], [0, 0], [0, 1]]);
    assert.deepEqual(moved.rows[0].columns[1].blocks.map((item) => item.type).slice(0, 4), ["name", "summary", "skills", "experience"]);
    assert.ok(moveSection(side, ["Move the skills section from the left sidebar to the right column.", "skills moved to right column", "skills removed from left sidebar"]));
    assert.equal(moveSection(side, ["move the skills to the right", "gold headings"]), null, "the other wish needs the designer");
    assert.equal(checkAsk("skills moved to right column", { ...startingDesign("resume", "ledger"), layout: moved }, null)!.ok, true);
    const boxed = readLayout({ rows: [{ blocks: ["name", { type: "monogram", box: { fill: "#1a4f3b" } }, { type: "rule", colour: "#c0a030" }, "experience"] }] }, "resume").layout!;
    assert.match(JSON.stringify(nameColours(boxed, ["#1a4f3a"])), /"fill":"accent".*#c0a030/);
    const plain = laid([{ columns: [{ blocks: ["name", "contact", "summary", "experience", "projects"] }] }, { columns: [{ blocks: ["skills"] }] }, { columns: [{ blocks: ["education"] }] }]);
    const beside = moveSection(plain, ["Move the skills to the right side."])!;
    assert.deepEqual(type(beside, "skills"), [0, 1]);
    assert.equal(findBlock(beside, "projects")!.columns, 1, "what follows the career keeps the full width");
    assert.ok(beside.rows.every((row) => row.columns.some((column) => column.blocks.length)));
    const alone = laid([{ columns: [{ blocks: ["name", "contact"] }] }, { columns: [{ width: 50, blocks: ["skills"] }, { blocks: ["experience", "projects", "education"] }] }]);
    assert.deepEqual(type(moveSection(alone, ["put my skills on the right"])!, "skills"), [1, 1]);
    for (const request of ["move the skills to the right and make them blue", "a new layout", "put my skills on the left"]) assert.equal(moveSection(side, [request]), null, request);
  } },
  { name: "empty sections leave no empty column, an empty photo frame becomes initials, and order works side by side", run: () => {
    const three = laid([{ columns: [{ blocks: ["name", "contact", "summary"] }] }, { columns: [{ blocks: ["experience"] }, { blocks: ["projects"] }] }, { columns: [{ blocks: ["education"] }, { blocks: ["skills"] }, { width: 40, blocks: ["languages"] }] }]);
    assert.equal(withoutEmpty(three, (type) => type !== "languages").rows[2].columns.length, 2);
    assert.equal(withoutEmpty(three, () => true).rows[2].columns.length, 3);
    const swapped = orderSections(three, ["summary", "projects", "experience", "education", "skills", "languages"] as Parameters<typeof orderSections>[1]);
    assert.deepEqual([findBlock(swapped, "projects")!.column, findBlock(swapped, "experience")!.column], [0, 1]);
    const framed = readLayout({ rows: [{ columns: [{ width: 36, blocks: [{ type: "space", size: 38 }] }, { blocks: ["name", "headline"] }] }, { blocks: ["experience"] }], shapes: [{ kind: "wave", colour: "accent", x: 0, y: 0, w: 210, h: 22 }, { kind: "circle", colour: "white", x: 18, y: 14, w: 31, h: 31 }, { kind: "ring", colour: "accent", x: 18, y: 14, w: 31, h: 31 }] }, "resume").layout!;
    const filled = fillPhoto(framed);
    assert.deepEqual([filled.shapes.map((shape) => shape.kind), findBlock(filled, "monogram")!.block.shape], [["wave"], "circle"]);
    const page = { ...startingDesign("resume", "ledger"), layout: filled };
    assert.match(checkAsk("photo in a circle at top left", page, null)!.why!, /initials/);
    assert.equal(checkAsk("rate skills out of five stars", page, null)!.never, true);
    const code = { ...page, params: { ...page.params, headingFont: "ibm-plex-mono" as const } };
    assert.equal(checkAsk("Monospace headings like a code editor", code, null)!.ok, true);
    assert.equal(similar(wants("dark page with one neon green accent").accent!, "#39ff14"), true);
    const small = { ...page, params: { ...page.params, size: 10 } };
    assert.equal(checkAsk("increase font size slightly", { ...small, params: { ...small.params, size: 10.5 } }, small)!.ok, true);
    assert.equal(checkAsk("make the text bigger", small, small)!.ok, false);
    const depots = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Southern Freight", role: "Manager", location: "Melbourne", timeFrom: "2019", description: "Run operations across 22 depots." }] });
    const line = (text: string) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, depots)?.problem ?? null;
    assert.match(line("Ran operations across 22 Melbourne depots.") ?? "", /Melbourne/);
    assert.equal(line("Ran operations across 22 depots."), null);
  } },
  { name: "a letter may not add detail the profile does not give, and handwriting is never used for a whole page", run: () => {
    const advert = { text: "Design exhibition graphics with curators. Manage colour profiles and bleed settings.", job: "Harbour Example Museum" };
    const letter = (text: string) => checkBlock({ id: "l1", text, sourceIds: ["e1"], origin: "rewritten" }, officer("Prepared all files for print. Art directed a 240 page cookbook."), advert)?.problem ?? null;
    assert.ok(letter("I prepared all files for print. This included managing colour profiles, bleed settings and file formats."));
    assert.ok(letter("I art directed a 240 page cookbook, which required close collaboration with editors and printers."));
    assert.equal(letter("I prepared all files for print."), null);
    assert.equal(letter("I art directed a 240 page cookbook, which is close to what your role needs."), null);
    const wants = parseInstruction("sign my name in a handwriting font");
    assert.equal(wants.wants?.bodyFont, undefined);
    assert.equal(applyWants(startingDesign("letter", "ledger"), { bodyFont: "caveat" } as Parameters<typeof applyWants>[1], "letter").params.bodyFont === "caveat", false);
  } },
  { name: "a new wish replaces an older one about the same section, and repeats are not checked again", run: () => {
    const earlier = ["navy sidebar on the left", "contact details and skills in the sidebar", "white text in the sidebar"];
    assert.deepEqual(newAsks(["navy sidebar on the left full height", "skills moved to the right"], earlier), ["skills moved to the right"]);
    const old = ["full-height navy sidebar on the left", "white text in the sidebar", "contact details and skills in the sidebar"];
    assert.deepEqual(newAsks(["contact details and skills in white text in the sidebar", "move the skills section to the right column"], old, "move skills to the right"), ["move the skills section to the right column"]);
    assert.deepEqual(newAsks(["gold section headings with line icons"], old, "gold headings with small line icons"), ["gold section headings with line icons"]);
    assert.deepEqual(keptAsks(earlier, ["skills moved to the right"]), ["navy sidebar on the left", "white text in the sidebar"]);
  } },
  { name: "the title under the name comes from the person's own titles and studies", run: () => {
    const title = (headline: string) => applyContentReply(base, facts, contentReply.parse({ headline, summary: "x y" })).headline;
    assert.equal(title("Software engineering graduate"), "Software engineering graduate");
    assert.equal(title("Chief Software Engineer"), undefined);
    assert.equal(title("Award-winning engineer"), undefined);
  } },
  { name: "ordinary words are never mistaken for entries in a lookup table", run: () => {
    assert.match(check("Built timber boats.", "Managed 45 staff and ran Kubernetes clusters as constructor.") ?? "", /45|Kubernetes/);
    assert.deepEqual(inventedFigures("constructor", "constructor valueOf toString"), []);
    assert.doesNotThrow(() => readLayout({ rows: [{ blocks: [{ type: "constructor" }, { type: "skills", style: "constructor" }] }] }, "resume"));
  } },
  { name: "a line the person asked to keep outlasts the others when space runs out", run: () => {
    assert.deepEqual(askedToKeep("One page. Keep the board and safety wording."), ["board", "safety"]);
    assert.deepEqual(askedToKeep("Keep it to one page"), []);
    const long = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Chief", timeFrom: "2019", timeTo: "2022", description: ["Ran the depots across the region.", "Cut cost per load by a tenth.", "Led two mergers in a year.", "Opened a new warehouse site.", "Chaired the safety committee.", "Reported monthly to the board."].join("\n") }] });
    const cut = trimContent(verbatimContent("resume", long), long, 0.2, "Keep the board and safety wording.");
    const left = cut.experience[0].bullets.map((block) => block.text).join(" ");
    assert.ok(cut.omitted.length > 0 && /safety committee/.test(left) && /to the board/.test(left), left);
  } },
  { name: "lines cut twice come back in their own order", run: () => {
    const long = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Clerk", timeFrom: "2019", timeTo: "2022", description: ["Kept the desk open.", "Swept the yard.", "Ran payroll for the depot.", "Filed the post.", "Sent out invoices each week.", "Set the tables."].map((line) => `- ${line}`).join("\n") }] });
    const whole = verbatimContent("resume", long);
    const once = trimContent(whole, long, 0.2, "payroll and invoices");
    const twice = trimContent(once, long, 0.3, "payroll and invoices");
    assert.ok(twice.omitted.length > once.omitted.length);
    assert.deepEqual(restoreCuts(twice).experience[0].bullets.map((block) => block.id), whole.experience[0].bullets.map((block) => block.id));
  } },
  { name: "taking something away is not treated as losing it", run: () => {
    const earlier = ["icons beside the section names", "jobs on a timeline"];
    assert.deepEqual(newAsks(["no icons beside the section names", "bigger headings"], earlier, "Remove the icons and make the headings bigger"), ["no icons beside the section names", "bigger headings"]);
    assert.deepEqual(keptAsks(earlier, ["no icons beside the section names"]), ["jobs on a timeline"]);
    assert.deepEqual(keptAsks(earlier, ["jobs as a plain list instead of a timeline"]), ["icons beside the section names"]);
    assert.deepEqual(newAsks(["skills on the right"], ["skills on the right"], "Skills are still not on the right! Also green headings"), ["skills on the right"]);
  } },
  { name: "sections in separate rows change places, and the order told is the order printed", run: () => {
    const design = { ...startingDesign("resume", "ledger"), layout: laid([{ blocks: ["name", "contact"] }, { blocks: ["summary", "experience", "projects"] }, { blocks: ["education", "skills"] }]) };
    const after = applyWants(design, parseInstruction("Put education before experience").wants);
    const printed = places(after.layout!).map(({ block }) => block.type).filter((type) => ["education", "experience"].includes(type));
    assert.deepEqual(printed, ["education", "experience"]);
    const side = { ...design, layout: laid([{ blocks: ["name", "contact"] }, { columns: [{ blocks: ["summary", "experience", "projects"] }, { width: 50, fill: "tint", blocks: ["education", "skills"] }] }]) };
    const held = applyWants(side, parseInstruction("Put education before experience").wants);
    assert.ok(held.order.indexOf("education") > held.order.indexOf("experience"), "not claimed when it did not happen");
  } },
  { name: "a key number needs the words that belong to it", run: () => {
    const own = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Engineer", timeFrom: "2019", timeTo: "2022", description: "- Introduced contract tests across 9 services.\n- Cut the nightly run to 12 minutes.\n- Looked after 3,200 staff across 22 depots." }] });
    const shown = (value: string, label: string) => { const layout = laid([{ blocks: ["name", { type: "stats", items: [{ value, label }, { value: "22", label: "depots" }] }, "experience"] }]); verifyStats(layout, own); return findBlock(layout, "stats")?.block.items?.map((item) => `${item.value} ${item.label}`) ?? []; };
    assert.deepEqual(shown("9", "Kubernetes services with contract tests"), ["9 services", "22 depots"]);
    assert.deepEqual(shown("12 minutes", "cut from the nightly run"), ["22 depots"]);
    assert.deepEqual(shown("3,200", "staff across 22 depots"), ["3,200 staff across 22 depots", "22 depots"]);
  } },
  { name: "a wish is settled by code only when all of it is covered", run: () => {
    const design = (rows: unknown[], extra: object = {}) => ({ ...startingDesign("resume", "ledger"), layout: { ...laid(rows), ...extra } });
    const two = design([{ blocks: ["name", "contact"] }, { columns: [{ blocks: ["summary", "experience", "projects"] }, { width: 50, blocks: [{ type: "skills", style: "chips" }, "education"] }] }], { footer: { show: "page", align: "right" }, shapes: [{ kind: "wave", from: "top-left", x: 0, y: 0, w: 210, h: 30, on: "first", colour: "accent" }] });
    assert.equal(checkAsk("experience on the left and skills on the right", two, null)?.ok, true);
    assert.equal(checkAsk("experience on the right and skills on the left", two, null)?.ok, false);
    for (const ask of ["contact details in the footer", "skills as green tags", "a wave along the bottom of the page", "a clean look that suits a photographer", "education on a timeline"]) assert.equal(checkAsk(ask, two, null), null, ask);
    assert.equal(checkAsk("skills as tags", two, null)?.ok, true);
  } },
  { name: "margins and new blocks are not put back as they were", run: () => {
    const before = laid([{ blocks: ["name", "contact"] }, { blocks: ["summary", "experience"] }]);
    const after = { ...structuredClone(before), margins: { top: 12, right: 14, bottom: 12, left: 14 } };
    assert.equal(keepArrangement(before, after, "Make the margins narrower").margins.left, 14);
    assert.notEqual(keepArrangement(before, after, "Gold headings").margins.left, 14);
  } },
  { name: "tense, places and repeated facts are judged from the right line", run: () => {
    assert.equal(keepTense("Manages a team of six. Managed the 2021 office move.", "Manage a team of six."), "Manage a team of six.");
    assert.equal(keepTense("Designed the depot signs.", "Design lead for the app."), "Design lead for the app.");
    assert.equal(keepTense("Rebuilt the refund service in Go.", "Rebuild the refund service in Go."), "Rebuilt the refund service in Go.");
    const at = (location: string, source: string, text: string) => checkBlock({ id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" }, buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Officer", location, timeFrom: "2019", timeTo: "2022", description: source }] }))?.problem ?? null;
    assert.equal(at("Sydney (Remote)", "Supported 40 staff who worked from home.", "Supported 40 remote staff."), null);
    assert.equal(at("Mobile, Alabama", "Built an app for iPhone.", "Built a mobile app for iPhone."), null);
    assert.match(at("Melbourne", "Ran 22 depots.", "Ran 22 Melbourne depots.") ?? "", /Melbourne/);
    assert.match(at("Melbourne", "Ran 22 depots.", "Ran 22 depots from 2019 to 2022.") ?? "", /beside the job/);
    assert.match(at("Melbourne", "Ran 22 depots.", "Ran 22 depots at Acme.") ?? "", /beside the job/);
  } },
  { name: "a letter may repeat what the advertisement says about the employer", run: () => {
    const advert = { text: "Acme Health serves regional hospitals, delivering medicines to remote communities.", job: "Officer at Acme Health" };
    assert.equal(check("Filed records.", "I admire how Acme Health serves regional hospitals, delivering medicines to remote communities.", advert as never), null);
  } },
  { name: "a restored line does not tell the same fact twice", run: () => {
    const two = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Acme", role: "Clerk", timeFrom: "2019", timeTo: "2022", description: "- Prepared weekly invoices for regular customers.\n- Answered customer calls about late orders." }] });
    const content = verbatimContent("resume", two);
    content.experience[0].bullets[1] = { ...content.experience[0].bullets[1], origin: "rewritten", text: "Prepared customer invoices in Xero." };
    const fixed = repairContent(content, two, checkContent(content, two, ""), "", null).content;
    assert.deepEqual(fixed.experience[0].bullets.map((block) => block.text), ["Prepared weekly invoices for regular customers.", "Answered customer calls about late orders."]);
  } },
  { name: "a skill group is not named after something the profile does not have", run: () => {
    const reply = applyContentReply(base, facts, contentReply.parse({ skills: [{ label: "Kubernetes and Azure", items: [facts.skills[0]] }, { label: "Languages and tools", items: [facts.skills[1]] }] }));
    assert.equal(reply.skills![0].label, "");
    assert.equal(reply.skills![1].label, "Languages and tools");
  } },
  { name: "a short career keeps every line, and none twice", run: () => {
    const small = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Cafe", role: "Barista", timeFrom: "2023", timeTo: "2025", description: "- Opened the cafe three mornings a week and balanced the till.\n- Trained two new staff on the coffee machine." }] });
    const content = verbatimContent("resume", small);
    content.experience[0].bullets = [{ ...content.experience[0].bullets[0], origin: "rewritten", text: "Balanced the till and opened the cafe three mornings weekly." }];
    assert.deepEqual(withEverything(content, small).experience[0].bullets.map((block) => block.text), ["Balanced the till and opened the cafe three mornings weekly.", "Trained two new staff on the coffee machine."]);
  } },
  { name: "a reply with a missing bracket is read, and a repeated key loses nothing", run: () => {
    assert.deepEqual(readLenientJson('{"experience":[{"id":"e1","bullets":[{"text":"A","sources":["e1"]},{"text":"B","sources":["e3"]]}],"note":"x"}'), { experience: [{ id: "e1", bullets: [{ text: "A", sources: ["e1"] }, { text: "B", sources: ["e3"] }] }], note: "x" });
    assert.deepEqual(readLenientJson('{"letter":{"paragraphs":[{"text":"One","sources":["e1"],"text":"Two","sources":["e2"],"text":"Three"}]}}'), { letter: { paragraphs: [{ text: "One", sources: ["e1"] }, { text: "Two", sources: ["e2"] }, { text: "Three" }] } });
    // Slips seen in designs: a list closed too soon, a quote after a number and a comment.
    assert.deepEqual(readLenientJson('{"rows":[{"a":1}],{"a":2}],"size":10","note":"see // here", // why\n"b":2}'), { rows: [{ a: 1 }, { a: 2 }], size: 10, note: "see // here", b: 2 });
    assert.deepEqual(readLenientJson('{"a":"line\nbreak \\"q\\" {x]","b":[1,-2.5,true,null,],"c":{"d":{}}}'), { a: 'line\nbreak "q" {x]', b: [1, -2.5, true, null], c: { d: {} } });
    assert.throws(() => readLenientJson('{"letter":{"paragraphs":[{"text":"One"'));
    assert.throws(() => readLenientJson('{"a":"stops in the mid'));
  } },
  { name: "asking to go back is told from asking to bring something back", run: () => {
    assert.equal(goingBack("no I liked the first one better, go back to how it was at the very start"), "first");
    assert.equal(goingBack("go back to version 3"), 3);
    assert.equal(goingBack("please put it back how it was"), "previous");
    assert.equal(goingBack("go back to the original"), "first");
    for (const text of ["bring the yellow back", "put French back, but keep the short profile", "go back to the original colour", "hmm no, go back to how it was before you took that job out", "put skills first", "undo the bold headings"]) assert.equal(goingBack(text), null, text);
    assert.equal(parseInstruction("go back to version 3").goBackTo, 3);
  } },
  { name: "one language can leave without the others", run: () => {
    const three = buildSnapshot({ ...PRIYA, languages: "English, French (fluent), Igbo" });
    const start = verbatimContent("resume", three);
    const less = applyContentReply(start, three, contentReply.parse({ languages: ["English", "Igbo"] }));
    assert.equal(languagesOf(less, three), "English, Igbo");
    assert.equal(less.showLanguages, true);
    assert.ok(rememberMissingLines(less, three).omitted.some((item) => item.what === "French (fluent)"));
    assert.deepEqual(rememberMissingLines(less, three).omitted.filter((item) => item.what === "English" || item.what === "Igbo"), []);
    assert.deepEqual(less.experience, start.experience);
    const design = startingDesign("resume", "ledger");
    assert.ok(describeChanges({ content: start, design, facts: three }, { content: less, design, facts: three }).includes("Languages: English, Igbo"));
    assert.deepEqual(applyContentReply(less, three, contentReply.parse({ languages: ["English", "French", "Igbo"] })).languages, undefined);
  } },
  { name: "a colour the person hates is refused, and one they want back is asked for", run: () => {
    const read = parseInstruction("actually I hate it in black and white. bring the yellow back but leave the skills where they are now").wants;
    assert.ok(read.not?.accents?.length);
    assert.ok(read.accent && similar(read.accent, applyWants(startingDesign("resume", "ledger"), parseInstruction("yellow accents").wants).params.accent));
  } },
  { name: "a smallest size holds for every line", run: async () => {
    assert.deepEqual([wants("text at least 12 point").minSize, wants("nothing smaller than 11pt").minSize, wants("12pt minimum please").minSize, wants("12pt text").minSize], [12, 11, 12, undefined]);
    const design = applyWants({ ...startingDesign("resume", "ledger"), layout: laid([{ blocks: ["name", "contact"] }, { blocks: ["summary", "experience", "projects", "education", "skills"] }]) }, parseInstruction("text at least 12 point").wants);
    const { html } = await buildPage(design, base, facts, 4);
    for (const [, size] of html().matchAll(/font-size:([\d.]+)(?:em|pt)/g)) assert.fail(`a size without a floor: ${size}`);
    assert.equal(checkAsk("text at least 12 point", design, null)?.ok, true);
    assert.equal(checkAsk("text at least 12 point", startingDesign("resume", "ledger"), null)?.ok, false);
  } },
  { name: "a thin line through words is a fault, and one between them is not", run: () => {
    const page = { width: 595, height: 842, text: "", lines: [{ text: "Dear Ms Petrova,", x: 79, y: 260, right: 180, size: 11 }] };
    const line = (y: number) => ({ kind: "line" as const, colour: "accent", on: "first" as const, from: "top-left" as const, x: 28, y, w: 68, h: 1, thickness: 1.5 });
    assert.equal(checkPatterns([line(90)], { pageCount: 1, pages: [page] }).length, 1);
    assert.equal(checkPatterns([line(94)], { pageCount: 1, pages: [page] }).length, 0);
    assert.equal(checkPatterns([line(84)], { pageCount: 1, pages: [page] }).length, 0);
  } },
  { name: "work of the present stays in the present", run: () => {
    const source = "- Lead the on-call rota for a team of six and write the incident reviews.\n- Rebuilt the refund service.";
    assert.equal(keepPresent(source, "Led the on-call rota for six and wrote the incident reviews."), "Lead the on-call rota for six and write the incident reviews.");
    assert.equal(keepPresent(source, "Rebuilt the refund service."), "Rebuilt the refund service.");
  } },
  { name: "a project is not told as work in a job", run: () => {
    const two = buildSnapshot({ name: "Ana Test", experiences: [{ companyName: "Corner Cafe", role: "Barista", timeFrom: "2023", timeTo: "2025", description: "- Opened the cafe three mornings a week." }], projects: [{ name: "Creek health survey", description: "Collected water samples from six sites and mapped the results." }] });
    const reply = applyContentReply(verbatimContent("resume", two), two, contentReply.parse({ experience: [{ id: "e1", bullets: [{ text: "Collected water samples from creek sites and mapped results.", sources: ["e1", "p1"] }] }] }));
    assert.deepEqual(reply.experience[0].bullets[0].sourceIds, ["e1"]);
    assert.match(checkContent(reply, two, "")[0]?.problem ?? "", /Creek health survey/);
  } },
  { name: "detail that only the advertisement has is not told as the person's own", run: () => {
    const advert = { text: "You will design wall graphics, labels and signs for our galleries.", job: "Exhibition Designer" };
    assert.ok(check("Made posters and wayfinding for a light festival.", "I made posters for a light festival, designing wall graphics, labels and wayfinding.", advert as never));
    assert.equal(check("Made posters and wayfinding for a light festival.", "I made posters and wayfinding for a light festival.", advert as never), null);
  } },
  { name: "what a small change does not mention stays as it was", run: () => {
    const before = { ...startingDesign("resume", "ledger"), layout: laid([{ blocks: [{ type: "name", size: 50 }, "contact"] }, { blocks: ["summary", "experience"] }]) };
    const after = structuredClone(before);
    after.params.accent = "#ffcc00"; after.params.bodyFont = "gelasio"; after.labels = { projects: "Selected work" };
    findBlock(after.layout, "name")!.block.size = 32;
    const kept = keepUnnamed(before, after, "put skills down the left side");
    assert.deepEqual([kept.params.accent, kept.params.bodyFont, kept.labels, findBlock(kept.layout!, "name")!.block.size], [before.params.accent, before.params.bodyFont, before.labels, 50]);
    assert.equal(keepUnnamed(before, after, "make it yellow").params.accent, "#ffcc00");
    assert.equal(keepUnnamed(before, after, "a playful magazine look").params.bodyFont, "gelasio");
  } },
  { name: "wording that was asked for and not done is said in the reply", run: () => {
    const { reply } = composeReply({ creating: true, kind: "resume", changes: [], met: [], unmet: [], wording: [{ ask: "says they have a PhD", why: "Your profile does not say so, so it was left out", part: false }], cannot: [], idea: "", styled: false, notes: [], cuts: 0, pageCount: 1, maxPages: null });
    assert.match(reply, /Not done in the wording: says they have a PhD \(your profile does not say so/);
  } },
  { name: "a newer place for the same panel replaces the older one", run: () => {
    assert.deepEqual(keptAsks(["navy column on the left", "white text"], ["the column on the right"]), ["white text"]);
  } },
  { name: "a yellow panel stays yellow and carries dark text", run: () => {
    assert.equal(fillFor("#d4a517", "#ffffff"), "#d4a517");
    assert.equal(fillFor("#e1c842", "#ffffff"), "#e1c842");
    assert.notEqual(fillFor("#3fa86b", "#ffffff"), "#3fa86b");
  } },
  { name: "a wish the page already meets does not start a new design", run: () => {
    const design = { ...startingDesign("resume", "ledger"), layout: laid([{ columns: [{ width: 60, fill: "accent", blocks: ["skills"] }, { blocks: ["name", "summary", "experience"] }] }]) };
    const brief = (asks: string[], wants = {}) => ({ intent: "style" as const, styleRequest: "", contentRequest: "", asks, wants }) as never;
    assert.equal(alreadySo(brief(["skills listed in a column on the left side"]), design, null, "put skills down the left side"), true);
    assert.equal(alreadySo(brief(["skills in a column on the right side"]), design, null, "put skills on the right"), false);
    assert.equal(alreadySo(brief(["skills listed in a column on the left side"]), design, null, "skills are still not on the left"), false);
    assert.equal(alreadySo(brief(["skills listed in a column on the left side"], { accent: "#ff0000" }), design, null, "skills left, red"), false);
  } },
  { name: "a figure the profile does not give is pointed out when the person said it", run: () => {
    const message = "Also say I managed 10,000 people.";
    const told = acceptStated(facts, message, ["managed 10,000 people"]);
    const id = told.stated[0].id;
    const page = (text: string): ContentDoc => ({ ...base, summary: { id: "s", text, sourceIds: ["summary", id], origin: "rewritten" } });
    assert.deepEqual(onTheirWord(page("Engineer who managed 10,000 people."), told, message), ["managed 10,000 people"]);
    assert.deepEqual(onTheirWord(page("Engineer."), told, message), []);
  } },
  { name: "names keep their capitals in a reply", run: () => {
    const said = (ask: string) => composeReply({ creating: true, kind: "resume", changes: [], met: [], unmet: [], wording: [{ ask, why: "", part: false }], cannot: [], idea: "", styled: false, notes: [], cuts: 0, pageCount: 1, maxPages: null }).reply;
    assert.match(said("PhD after the name"), /: PhD after/);
    assert.match(said("Example Ports Authority shows Chief Executive"), /: Example Ports/);
    assert.match(said("Each job is one line"), /: each job/);
  } },
  { name: "a letter written as one long paragraph keeps its body", run: () => {
    const part = (n: number) => `Paragraph ${n} says what I built and why it helped the team to work faster. In part ${n} I explain which services changed, who used them each day, and what I would do again.`;
    const reply = contentReply.parse({ letter: { greeting: "Dear hiring team,", paragraphs: [{ text: [1, 2, 3].map(part).join("\n\n"), sources: ["e1"] }, { text: "Paragraph 1 says what I built and why it helped the team to work faster.", sources: ["e1"] }], closing: "Kind regards," } });
    const letter = applyContentReply(plainLetter(facts, { jobTitle: "Engineer", company: "Example", jobText: "" } as never), facts, reply);
    assert.equal(letter.letter!.paragraphs.length, 3);
    assert.ok(bodyWords(letter) > LEAST_WORDS);
  } },
  { name: "lines told in another language are not printed a second time", run: () => {
    const few = buildSnapshot({ name: "Ana Test", skills: "Typography, Packaging, Art direction, Branding, Figma", experiences: [{ companyName: "Field", role: "Designer", timeFrom: "2020", timeTo: "2022", description: "- Designed packaging for nine food makers.\n- Prepared all files for print." }] });
    const reply = contentReply.parse({ experience: [{ id: "e1", bullets: [{ text: "Diseñé empaques para nueve fabricantes de alimentos.", sources: ["e1"] }, { text: "Preparé todos los archivos para su impresión.", sources: ["e1"] }] }], skills: [{ label: "", items: ["Tipografía", "Empaques", "Dirección de arte", "Marca", "Figma"] }] });
    const spanish = withEverything(applyContentReply(verbatimContent("resume", few), few, reply), few);
    assert.equal(spanish.experience[0].bullets.length, 2);
    assert.equal(spanish.skills.flatMap((group) => group.items).length, 5);
  } },
  { name: "how something looks is not checked in the text", run: () => {
    assert.deepEqual(onlyWording(["skills in three even columns", "hospital names in bold", "all text is in Spanish", "says they lead a shift team"], ["resume text in Spanish"]), ["says they lead a shift team"]);
  } },
  { name: "a wide panel with nothing in it is left out, a stripe stays", run: () => {
    const layout = laid([{ columns: [{ blocks: ["experience"] }, { width: 64, fill: "tint", blocks: [] }] }, { columns: [{ blocks: ["skills"] }, { width: 8, fill: "accent", blocks: [] }] }]);
    assert.deepEqual(withoutEmpty(layout, () => true).rows.map((row) => row.columns.length).slice(0, 2), [1, 2]);
  } },
  { name: "letters as bright as the shape behind them are found", run: () => {
    const [width, height] = [600, 200];
    const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) { const letter = x % 7 < 3 && y > 86 && y < 101; pixels.set(letter ? [20, 125, 120, 255] : [93, 107, 112, 255], (y * width + x) * 4); }
    const pdf = { pageCount: 1, pages: [{ width, height, text: "", lines: [{ text: "Zoe Castellanos", x: 50, y: 100, right: 350, size: 20 }] }] };
    assert.equal(checkPicture([{ png: Buffer.alloc(0), width, height, pixels }], pdf)[0]?.code, "contrast");
  } },
  { name: "a skill is not told as work in a job that never mentions it", run: () => {
    const nurse = buildSnapshot({ name: "Ana Test", skills: "Palliative care, Infection control, Family communication", experiences: [{ companyName: "Example Hospital", role: "Nurse", timeFrom: "2013", timeTo: "2016", description: "- Worked on a 30 bed general medical ward.\n- Helped move the ward from paper charts to electronic records." }] });
    const wrong = (text: string) => untold(nurse, "e1", { id: "e1.1", text, sourceIds: ["e1"], origin: "rewritten" });
    for (const text of ["Provided palliative care in a high-volume medical setting.", "Maintained infection control standards in high-acuity environments.", "Handled family communication during critical patient care."]) assert.equal(wrong(text), true, text);
    for (const text of ["Supported the ward's move from paper charts to electronic records.", "Cared for patients on a 30-bed general medical ward.", "Trabajó en una sala de medicina general con 30 camas."]) assert.equal(wrong(text), false, text);
    const reply = applyContentReply(verbatimContent("resume", nurse), nurse, contentReply.parse({ experience: [{ id: "e1", bullets: [{ text: "Worked on a 30-bed general medical ward.", sources: ["e1"] }, { text: "Provided palliative care in a high-volume medical setting.", sources: ["e1"] }] }] }));
    const fixed = repairContent(reply, nurse, checkContent(reply, nurse, "")).content;
    assert.ok(!JSON.stringify(fixed.experience).includes("palliative"));
  } },
  { name: "a contact detail is left off however the request is spelled", run: () => {
    const hidden = (text: string) => [...(parseInstruction(text).wants.hideContacts ?? [])].sort();
    assert.deepEqual(hidden("dont put phone nummber, only emial. thank you"), ["linkedin", "phone", "website"]);
    assert.deepEqual(hidden("Please don't print my phone number"), ["phone"]);
    assert.deepEqual(hidden("I do not want my mobile on it"), ["phone"]);
    assert.deepEqual(hidden("put my phone number at the top"), []);
    assert.deepEqual(hidden("don't put my name in blue"), []);
  } },
  { name: "a coloured ring behind words is found, a ring in empty space is not", run: () => {
    const page = { width: 595, height: 842, text: "", lines: [{ text: "Skills", x: 440, y: 340, right: 480, size: 12 }] };
    const ring = (x: number, colour = "accent") => ({ kind: "ring", colour, on: "first", from: "top-left", x, y: 100, w: 40, h: 40, thickness: 6 }) as never;
    const found = (shape: never) => checkPatterns([shape], { pageCount: 1, pages: [page] }).length;
    assert.equal(found(ring(128)), 1);
    assert.equal(found(ring(20)), 0);
    assert.equal(found(ring(128, "tint")), 0);
    assert.equal(found(ring(142)), 0, "words inside the ring are fine");
  } },
  { name: "notes about sources are not printed and do not cost a true sentence", run: () => {
    assert.equal(withoutNotes("I led the redesign (e1), then taught it (e1, p2)."), "I led the redesign, then taught it.");
    assert.equal(withoutNotes("I have not used AutoCAD professionally (skills)."), "I have not used AutoCAD professionally.");
    assert.equal(withoutNotes("I have not used Kubernetes in a job, as stated in my own words."), "I have not used Kubernetes in a job.");
    assert.equal(withoutNotes("Bachelor of Design (Visual Communication), and strong (soft) skills."), "Bachelor of Design (Visual Communication), and strong (soft) skills.");
    const reply = contentReply.parse({ letter: { paragraphs: [{ text: "My work is on show (e1).", sources: ["e1"] }] } });
    assert.equal(reply.letter!.paragraphs[0].text, "My work is on show.");
  } },
  { name: "a missing name that is in the profile is not blamed on the profile", run: async () => {
    const deps = { complete: async () => JSON.stringify({ answers: [{ n: 1, done: "no", why: "your profile does not say so, so it was left out" }, { n: 2, done: "no", why: "your profile does not say so, so it was left out" }] }) } as never;
    const gaps = await checkWording(deps, { asks: [`mentions ${facts.experience[0].company}`, "mentions Oxford"], content: verbatimContent("resume", facts), facts });
    assert.match(gaps[0].why, /is in your profile/);
    assert.match(gaps[1].why, /does not say so/);
  } },
  { name: "changing one colour for another changes that colour and nothing else, without a model", run: () => {
    const red = parseInstruction("change only the red accent to a deep blue, don't touch anything else");
    assert.equal(red.simple, true);
    assert.ok(red.wants.swap && !red.wants.accent);
    const base = startingDesign("resume", "ledger");
    base.params.accent = "#c8102e"; base.params.ink = "#111111";
    base.layout!.shapes = [{ kind: "line", colour: "#c4161c", x: 0, y: 0, w: 60, h: 1, on: "all", from: "top-left" }];
    const after = applyWants(base, red.wants);
    assert.ok(sameFamily(after.params.accent, "#1f3a8a"), after.params.accent);
    assert.equal(after.params.ink, "#111111");
    assert.ok(!sameFamily(after.layout!.shapes[0].colour === "accent" ? after.params.accent : after.layout!.shapes[0].colour, "#c4161c"));
    assert.deepEqual(after.layout!.rows, base.layout!.rows);
    const amber = parseInstruction("change the green to amber, only the text colour, leave the background and everything else alone");
    assert.equal(amber.simple, true);
    assert.ok(amber.wants.swap);
    assert.equal(parseInstruction("change the green to amber and make my name bigger").simple, false);
    assert.equal(parseInstruction("keep the summary and rewrite the rest").exact, "keep the summary and rewrite the rest");
  } },
  { name: "asked for shorter, a resume gets shorter and stays shorter", run: () => {
    assert.deepEqual(readShorter("make it shorter, it's too busy, drop the oldest job if you need to"), { share: 0.25 });
    assert.deepEqual(readShorter("make it shorter, the hospital only wants the last ten years"), { years: 10 });
    assert.deepEqual(readShorter("drop the oldest job"), { oldest: true });
    assert.equal(readShorter("I managed the site for the last ten years, add that"), undefined);
    assert.equal(readShorter("make my name shorter"), undefined);
    const long = buildSnapshot(LONG);
    const whole = verbatimContent("resume", long);
    const words = (content: ContentDoc) => content.experience.flatMap((item) => item.bullets).reduce((sum, block) => sum + block.text.split(/\s+/).length, 0);
    const cut = shortenFor(whole, whole, long, { share: 0.25 }, "");
    assert.ok(words(cut) < words(whole) * 0.85, `${words(cut)} of ${words(whole)}`);
    assert.equal(words(restoreCuts(cut)), words(cut));
    assert.equal(shortenFor(whole, whole, long, { oldest: true }, "").experience.length, whole.experience.length - 1);
    const trimmed = trimContent(whole, long, 0.4);
    assert.ok(putBack(trimmed, 2).omitted.filter((item) => item.cut).length === trimmed.omitted.filter((item) => item.cut).length - 2);
  } },
  { name: "a panel cut into rows becomes one, and meeting lines become one", run: () => {
    const joined = laid([{ columns: [{ blocks: ["name", "summary"] }, { width: 66, fill: "second", blocks: ["contact", "skills"] }] }, { columns: [{ blocks: ["experience"] }, { width: 66, fill: "second", blocks: [{ type: "space", size: 8 }] }] }]);
    assert.equal(joined.rows.length, 1);
    assert.equal(joined.rows[0].columns.length, 2);
    assert.ok(joined.rows[0].columns[1].fill);
    const ruled = laid([{ blocks: ["name", "contact", { type: "rule" }] }, { line: "above", columns: [{ blocks: [{ type: "rule" }, "experience"] }, { width: 50, blocks: ["skills", { type: "rule" }] }] }]);
    assert.equal(ruled.rows[1].line, undefined);
    assert.ok(!ruled.rows[1].columns[1].blocks.some((item) => "type" in item && item.type === "rule"));
  } },
  { name: "a half empty column is evened out unless the person placed the section", run: () => {
    const lopsided = laid([{ blocks: ["name", "contact"] }, { columns: [{ blocks: ["summary"] }, { width: 100, blocks: ["experience", "projects", "education", "skills"] }] }]);
    const count = (layout: typeof lopsided) => layout.rows[1].columns[0].blocks.length;
    assert.ok(count(balanceColumns(lopsided, base, "", 172)) > count(lopsided));
    assert.equal(count(balanceColumns(lopsided, base, "projects, education, skills and languages on the right", 172)), count(lopsided));
  } },
  { name: "words on the page that are not facts must be the person's own", run: () => {
    const layout = laid([{ blocks: ["name", "experience", { type: "note", text: "Sheet 01" }, { type: "note", text: "Award winner" }] }]);
    keepNotes(layout, "a title block with the sheet number 01");
    assert.deepEqual(places(completeLayout(layout, "resume", [])).filter(({ block }) => block.type === "note").map(({ block }) => block.text), ["Sheet 01"]);
    const signs = readLayout({ rows: [{ blocks: [{ type: "name", before: "CEO " }] }], headings: { before: "[", after: "]", also: "Polish" } }).layout!;
    assert.equal(places(signs)[0].block.before, undefined);
    assert.deepEqual([signs.headings.before, signs.headings.after, signs.headings.also], ["[", "]", "pl"]);
    assert.ok(!WANTS_STATS.test("with the sheet number 01") && WANTS_STATS.test("show my key numbers"));
  } },
  { name: "two pages please is a length to fill, at most two is a limit", run: () => {
    assert.equal(parseInstruction("Two pages please, fill both").minPages, 2);
    assert.equal(parseInstruction("no more than two pages").minPages, undefined);
    assert.equal(parseInstruction("one page").minPages, undefined);
  } },
  { name: "a job or project with one line still keeps its bullet", run: async () => {
    const one = structuredClone(base);
    one.experience[1].bullets = one.experience[1].bullets.slice(0, 1);
    one.projects[0].bullets = one.projects[0].bullets.slice(0, 1);
    const html = (await buildPage(startingDesign("resume", "ledger"), one, facts)).html();
    assert.match(html, /\.bu\{[^}]*list-style:disc outside/);
    assert.doesNotMatch(html, /li:only-child/);
    assert.match(html, /Built the driver tracking API/);
    assert.doesNotMatch((await buildPage(seedDesign("harbour"), one, facts)).html(), /li:only-child/);
  } },
]);
