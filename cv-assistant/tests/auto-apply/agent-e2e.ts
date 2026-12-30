/**
 * End-to-end check of the local apply agent against employer forms served from this machine. No real employer is
 * contacted: every variant is a page this script serves, and it counts how many applications actually arrived.
 * Run with `npm run test:agent` (needs Playwright's Chromium).
 */
import http from "node:http";
import { chromium, type Page } from "playwright";
import { inferCountry, inspectHeldPage, runApplyAgent as runAgent } from "../../src/lib/auto-apply/agent";
import { showNotice } from "../../src/lib/auto-apply/chrome-session";
import type { AutofillPack } from "../../src/lib/auto-apply/pack";
import { answerOpenFields, mayWriteOpenAnswers, savedOpenAnswers } from "../../src/lib/auto-apply/open-answers";
import { EMPTY_PREFERENCES } from "../../src/lib/auto-apply/questions";
import type { JsonGenerate } from "../../src/lib/auto-apply/answer-check";

// The database ledger that grants permission to submit is tested in ledger-tests.ts; here every submit run is allowed.
const runApplyAgent = (args: Parameters<typeof runAgent>[0]) => runAgent({ beforeSubmit: async () => ({ ok: true }), ...args });


const FIELDS = `
<label for="name">Full name *</label><input id="name" name="name" required>
<label for="email">Email *</label><input id="email" name="email" type="email" required>
<label for="phone">Phone</label><input id="phone" name="phone">
<label for="rights">Are you legally authorized to work in Australia? *</label>
<select id="rights" name="rights" required><option value="">Choose</option><option>Yes</option><option>No</option></select>
<label for="letter">Cover letter</label><textarea id="letter" name="letter"></textarea>
<label for="resume">Resume *</label><input id="resume" name="resume" type="file" required>
<label><input id="consent" name="consent" type="checkbox" required> I agree to the privacy policy *</label>
<p>Will you now or in the future require sponsorship? *</p><ul><li><label><input type="radio" name="sponsor" value="Yes" required> Yes</label></li><li><label><input type="radio" name="sponsor" value="No"> No</label></li></ul>`;

// Ashby draws Yes/No questions as two buttons with data-option, not radios; a required one has a "*" and needs one pressed.
const ASHBY_YES_NO = `<script>function pickOption(b){b.parentElement.querySelectorAll('button[data-option]').forEach(function(x){x.setAttribute('aria-pressed','false');x.style.background='transparent';});b.setAttribute('aria-pressed','true');b.style.background='#1d1b3e';}</script><div><div>Will you now or in the future require visa sponsorship to work in Australia?*</div><div><button type="button" data-option="yes" aria-pressed="false" style="background:transparent" onclick="pickOption(this)">Yes</button><button type="button" data-option="no" aria-pressed="false" style="background:transparent" onclick="pickOption(this)">No</button></div></div>`;

const page = (extra = "", message = "", button = "Submit application") => `<!doctype html><html><body><h1>Backend Engineer</h1>${message}
<form method="post" action="/apply" enctype="multipart/form-data">${FIELDS}${extra}<button type="submit">${button}</button></form></body></html>`;

/** Every case has its own form server and browser, so cases run side by side and never share a count. */
type Case = { port: number; received: number; lastBody: string; /** The path of every POST the form server received, in order. */ posts: string[] };
const formServer = (state: Case) => http.createServer((req, res) => {
  const url = req.url || "/";
  if (req.method === "POST") {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      state.posts.push(url);
      if (url.startsWith("/step")) { res.setHeader("content-type", "text/html; charset=utf-8"); return res.end(STEPS[url] || ""); }
      // Continue sent the details; the next page asks for something the approved answers do not cover.
      if (url === "/t-gap-next") { state.received += 1; res.setHeader("content-type", "text/html; charset=utf-8"); return res.end(`${HEAD_PAGE}<form method="post" action="/apply"><label for="years">Years of experience *</label><input id="years" name="years" required><button>Submit application</button></form></body></html>`); }
      // Next sends the details, and the page it opens is moved on to a job board at once.
      if (url === "/t-handover-next") { res.setHeader("content-type", "text/html; charset=utf-8"); return res.end(`<!doctype html><html><body><h1>Backend Engineer</h1><script>location.replace("https://www.linkedin.com/jobs/continue");</script></body></html>`); }
      state.received += 1;
      state.lastBody = body;
      const mode = req.headers.referer?.split("/").pop() || "";
      res.setHeader("content-type", "text/html; charset=utf-8");
      // The stepper moves to "Application complete" while the form still has its Submit button, as some wizards do.
      if (mode === "t-progress") return res.end(`<!doctype html><html><body><h1>Backend Engineer</h1><ol><li class="done">Your details</li><li class="current">Application complete</li></ol><form method="post" action="/apply">${CONTACT}${SUBMIT}</form></body></html>`);
      if (mode === "form-reject") return res.end(page("", `<p class="error">This field is required: Phone</p>`));
      if (mode === "form-silent") return res.end(page());
      if (mode === "t-continue-sends") return res.end("<!doctype html><html><body><p>Welcome back.</p></body></html>");
      res.end(`<!doctype html><html><body><h1>Thank you for applying</h1><p>Your application has been received.</p></body></html>`);
    });
    return;
  }
  res.setHeader("content-type", "text/html; charset=utf-8");
  if (url === "/form-captcha") return res.end(page(`<iframe title="hCaptcha challenge" src="/hcaptcha-frame" width="300" height="78"></iframe>`));
  if (url === "/form-recaptcha-badge") return res.end(page(`<div class="grecaptcha-badge" style="position:fixed;bottom:14px;right:-186px"><iframe title="reCAPTCHA" src="/recaptcha/enterprise/anchor" width="256" height="60"></iframe></div>`));
  // Greenhouse's react-select: the input stays empty, the choice shows beside it, and a hidden unlabeled input only serves validation.
  if (url === "/form-react-select") return res.end(page(`<div class="select-shell"><label for="country">Country *</label><div class="select__control"><div class="select__single-value">Australia</div><input id="country" role="combobox" aria-required="true" class="select__input" value=""></div><input class="requiredInput" required style="opacity:0;height:1px"></div>`));
  if (url === "/form-restricted") return res.end(`<!doctype html><html><body><h1>Access is temporarily restricted</h1><p>We detected unusual activity from your device or network.</p><iframe title="challenge" src="/hcaptcha-frame" width="300" height="78"></iframe></body></html>`);
  if (url === "/form-custom-dropdown") return res.end(page(`<label for="contact">Preferred contact method</label><div id="contact" role="button" tabindex="0" class="custom-select">Choose one</div>`));
  if (url === "/form-cover-file") return res.end(page(`<label for="cover">Cover letter file</label><input id="cover" name="cover" type="file">`));
  if (url === "/form-yesno") return res.end(page(ASHBY_YES_NO));
  if (url === "/form-radio-select") return res.end(page(`<div><div>Where will you work?</div><label><input type="radio" name="wh" value="office"> In one of our beautiful offices</label><label><input type="radio" name="wh" value="hybrid"> Hybrid - a combination of office and remote</label></div>`));
  if (url === "/hcaptcha-frame") return res.end("<p>captcha</p>");
  if (url === "/form-hidden-captcha") return res.end(page(`<iframe title="Widget containing checkbox for hCaptcha security challenge" src="/hcaptcha-frame" style="visibility:hidden;position:fixed;top:0;left:0;width:100%;height:100%"></iframe>`));
  if (url === "/form-badge") return res.end(page(`<p style="font-size:9px">This site is protected by reCAPTCHA and the Google Privacy Policy.</p>`));
  if (url === "/form-extra") return res.end(page(`<label for="years">Years of experience *</label><input id="years" name="years" required>`));
  if (url === "/form-location") return res.end(`<!doctype html><html><body><h1>Backend Engineer</h1><form method="post" action="/apply" enctype="multipart/form-data">${FIELDS}
<label for="loc">Current location *</label><input id="loc" name="location" required><input type="hidden" id="sel" name="selectedLocation" required>
<div class="dropdown-container"><div class="dropdown-loading-results" style="display:none">Loading</div><div class="dropdown-results"></div></div>
<script>var inp=document.getElementById('loc'),box=document.querySelector('.dropdown-results'),ld=document.querySelector('.dropdown-loading-results');
inp.addEventListener('keyup',function(){ld.style.display='block';box.innerHTML='';setTimeout(function(){ld.style.display='none';
['Melbourne, FL, USA','Melbourne, Victoria, AUS'].forEach(function(t){var d=document.createElement('div');d.className='dropdown-location';d.textContent=t;d.onclick=function(){inp.value=t;document.getElementById('sel').value=t;box.innerHTML='';};box.appendChild(d);});},2500);});</script>
<button type="submit">Submit application</button></form></body></html>`);
  if (url === "/form-parse") return res.end(page(`<div id="note"></div><script>document.getElementById('resume').addEventListener('change',function(){var n=document.getElementById('note');n.textContent='Parsing your resume. Autofilling key fields...';setTimeout(function(){document.getElementById('name').value='WRONG PARSED NAME';n.textContent='';},2500);});</script>`));
  if (url === "/form-steps") return res.end(STEPS["/form-steps"]);
  if (url === "/form-spa") return res.end(SPA);
  if (url === "/form-frame") return res.end(`<!doctype html><html><body><h1>Backend Engineer</h1><p>About us</p><iframe src="/form" width="900" height="900"></iframe></body></html>`);
  if (url === "/form-shadow") return res.end(SHADOW);
  if (url === "/form-late-login") return res.end(LATE_LOGIN);
  if (TRICKY[url]) return res.end(`<!doctype html><html><head><meta charset="utf-8"></head><body><h1>Backend Engineer</h1>${TRICKY[url]}</body></html>`);
  if (url === "/form-login") return res.end(`<html><body><h1>Sign in to apply</h1><p>Log in to apply for this role.</p></body></html>`);
  res.end(page());
});

const HEAD = "<!doctype html><html><body><h1>Backend Engineer</h1>";
// Three server-rendered pages: contact details, questions, review.
const STEPS: Record<string, string> = {
  "/form-steps": `${HEAD}<form method="post" action="/step2"><label for="name">Full name *</label><input id="name" name="name" required><label for="email">Email *</label><input id="email" name="email" required><button>Next</button></form></body></html>`,
  "/step2": `${HEAD}<h2>Questions</h2><form method="post" action="/step3"><label for="rights">Are you legally authorized to work in Australia? *</label><select id="rights" name="rights" required><option value="">Choose</option><option>Yes</option><option>No</option></select><button>Save and continue</button></form></body></html>`,
  "/step3": `${HEAD}<h2>Review</h2><form method="post" action="/apply"><label><input id="consent" name="consent" type="checkbox" required> I agree to the privacy policy *</label><button>Submit application</button></form></body></html>`,
};
// One page that swaps its fields in place; the second step asks something the approved answers do not cover.
const SPA = `${HEAD}<form method="post" action="/apply"><div id="a"><label for="name">Full name *</label><input id="name" name="name" required><button type="button" onclick="document.getElementById('a').style.display='none';document.getElementById('b').style.display='block'">Continue</button></div><div id="b" style="display:none"><label for="years">Years of experience *</label><input id="years" name="years" required><button>Submit application</button></div></form></body></html>`;
const SHADOW = `${HEAD}<job-form></job-form><script>customElements.define('job-form',class extends HTMLElement{connectedCallback(){var r=this.attachShadow({mode:'open'});r.innerHTML='<form method="post" action="/apply"><label for="name">Full name *</label><input id="name" name="name" required><label for="email">Email *</label><input id="email" name="email" required><label for="phone">Phone</label><input id="phone" name="phone"><label for="years">Years of experience *</label><input id="years" name="years" required><button>Submit application</button></form>';}});</script></body></html>`;
const LATE_LOGIN = `<html><body><div id="w"><h1>Sign in to apply</h1><p>Log in to apply for this role.</p><button onclick="document.getElementById('w').remove();document.getElementById('f').style.display='block'">Enter</button></div><div id="f" style="display:none"><h1>Backend Engineer</h1><form method="post" action="/apply"><label for="name">Full name *</label><input id="name" name="name" required><label for="email">Email *</label><input id="email" name="email" required><button>Submit application</button></form></div></body></html>`;

const pack = (applyUrl: string): AutofillPack => ({
  kind: "cva-autofill",
  version: 1,
  job: { title: "Backend Engineer", company: "Mock Co", applyUrl, provider: "mock" },
  fields: [
    { fieldName: "name", label: "Full name", type: "text", required: true, value: "Taylor Nguyen", options: [] },
    { fieldName: "email", label: "Email", type: "email", required: true, value: "taylor@example.com", options: [] },
    { fieldName: "phone", label: "Phone", type: "text", required: false, value: "0400 123 456", options: [] },
    { fieldName: "rights", label: "Are you legally authorized to work in Australia?", type: "select", required: true, value: "Yes", options: ["Yes", "No"] },
    { fieldName: "letter", label: "Cover letter", type: "textarea", required: false, value: "Dear team, I built the API that serves 40,000 daily requests.", options: [] },
    { fieldName: "sponsor", label: "Will you now or in the future require sponsorship?", type: "select", required: true, value: "No", options: ["Yes", "No"] },
    { fieldName: "consent", label: "I agree to the privacy policy", type: "boolean", required: true, value: "Yes", options: ["Yes", "No"] },
  ],
  coverLetter: "Dear team",
  createdAt: new Date().toISOString(),
});

const profile = { name: "Taylor Nguyen", email: "taylor@example.com", phone: "0400 123 456", skills: "TypeScript, Python", experiences: [{ companyName: "Northwind Analytics", role: "Software Engineer", description: "Built an API. Cut report time from 90 seconds to 25 seconds." }] } as never;

const openBrowser = () => chromium.launch({ headless: true, executablePath: process.env.AUTO_APPLY_BROWSER_PATH || undefined }).catch(() => chromium.launch({ headless: true, channel: "chrome" }));

type Tools = { at: Case; run: (path: string, mode: "check" | "submit", extra?: Record<string, unknown>) => ReturnType<typeof runAgent>; check: (name: string, ok: boolean, detail?: string) => void };

const CASES: Array<(tools: Tools) => Promise<void>> = [
  async ({ at, run, check }) => {
    const result = await run("/form", "check");
    check("check mode fills the form and reports it ready", result.status === "ready", JSON.stringify(result));
    check("check mode never sends the application", at.received === 0, `received ${at.received}`);
  },
  async ({ at, run, check }) => {
    const result = await run("/form", "submit");
    check("submit mode sends the application once and reads the confirmation", result.status === "submitted" && at.received === 1 && /thank you|received/i.test(result.confirmation || ""), JSON.stringify(result));
    check("the resume reached the employer as a PDF", /%PDF/.test(at.lastBody) || /Taylor Nguyen - Resume\.pdf/.test(at.lastBody), at.lastBody.slice(0, 200));
    check("a radio group whose options sit in separate list items is answered by its shared name", /name="sponsor"\r\n\r\nNo/.test(at.lastBody), at.lastBody.slice(0, 600));
    check("the approved answers reached the employer", /Taylor Nguyen/.test(at.lastBody) && /taylor@example\.com/.test(at.lastBody) && /40,000 daily requests/.test(at.lastBody), at.lastBody.slice(0, 300));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-captcha", "submit");
    check("a visible CAPTCHA stops the agent before anything is sent", result.status === "blocked" && /CAPTCHA/i.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ run, check }) => {
    const result = await run("/form-badge", "submit");
    check("a reCAPTCHA badge line is not a challenge", result.status === "submitted", JSON.stringify(result));
  },
  async ({ run, check }) => {
    const result = await run("/form-hidden-captcha", "check");
    check("an invisible hCaptcha frame, as on real Lever forms, is not a challenge", result.status === "ready", JSON.stringify(result));
  },
  async ({ run, check }) => {
    const result = await run("/form-recaptcha-badge", "check");
    check("the reCAPTCHA Enterprise badge frame, as on real Greenhouse forms, is not a challenge", result.status === "ready", JSON.stringify(result));
  },
  async ({ at, check }) => {
    // An optional custom dropdown the agent cannot set is a gap, not a ready form.
    const withDropdown = (path: string) => ({ ...pack(`http://127.0.0.1:${at.port}${path}`), fields: [...pack(`http://127.0.0.1:${at.port}${path}`).fields, { fieldName: "contact", label: "Preferred contact method", type: "select", required: false, value: "Email", options: ["Email", "Phone"] }] });
    const result = await runApplyAgent({ pack: withDropdown("/form-custom-dropdown"), profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("an answered dropdown the agent cannot fill blocks the check instead of passing as ready", result.status === "blocked" && /could not fill/i.test(result.reason) && /Preferred contact method/.test(result.reason), JSON.stringify(result));
  },
  async ({ run, check }) => {
    const result = await run("/form-yesno", "check");
    check("a required Yes/No question left unpressed blocks the check, as Ashby's submit would reject it", result.status === "blocked" && /sponsorship/i.test(result.reason), JSON.stringify(result).slice(0, 300));
  },
  async ({ at, check }) => {
    const withSponsorship = { ...pack(`http://127.0.0.1:${at.port}/form-yesno`), fields: [...pack(`http://127.0.0.1:${at.port}/form-yesno`).fields, { fieldName: "sponsor_ashby", label: "Will you now or in the future require visa sponsorship to work in Australia?", type: "select", required: true, value: "No", options: ["Yes", "No"] }] };
    const result = await runApplyAgent({ pack: withSponsorship, profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("an Ashby Yes/No question is answered from the approved answers and the check passes", result.status === "ready", JSON.stringify(result).slice(0, 300));
  },
  async ({ run, check }) => {
    const result = await run("/form-restricted", "check");
    check("a site that refuses automated access is reported as that, not as a CAPTCHA", result.status === "blocked" && /blocked automated access/i.test(result.reason), JSON.stringify(result));
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: { ...pack(`http://127.0.0.1:${at.port}/form-radio-select`), fields: [...pack(`http://127.0.0.1:${at.port}/form-radio-select`).fields, { fieldName: "wh", label: "Where will you work?", type: "select", required: false, value: "Hybrid - a combination of office and remote", options: ["In one of our beautiful offices", "Hybrid - a combination of office and remote"] }] }, profile, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a select answered from a list of radio options is submitted with the chosen option", at.received === 1 && /name="wh"\r\n\r\nhybrid/.test(at.lastBody) && result.status === "submitted", JSON.stringify(result).slice(0, 200) + " " + (at.lastBody.match(/name="wh"[\s\S]{0,30}/) || ["none"])[0]);
  },
  async ({ at, run, check }) => {
    const result = await run("/form-cover-file", "submit");
    check("the generated cover letter reaches a cover-letter file field as a PDF", result.status === "submitted" && at.received === 1 && /Cover Letter\.pdf/.test(at.lastBody), JSON.stringify(at.lastBody.match(/filename="[^"]*"/g)) + " " + at.received);
  },
  async ({ run, check }) => {
    const result = await run("/form-react-select", "check");
    check("a react-select that shows its choice counts as filled", result.status === "ready", JSON.stringify(result));
  },
  async ({ check }) => {
    check("the country is read from an Australian state or phone", inferCountry({}, "Melbourne, VIC") === "Australia" && inferCountry({ phone: "0400 123 456" }) === "Australia" && inferCountry({ phone: "+61 400 123 456" }) === "Australia");
    check("an unclear country is left empty", inferCountry({ phone: "" }, "Paris") === "");
  },
  async ({ at, run, check }) => {
    const result = await run("/form-parse", "submit");
    check("a form that parses the resume and autofills its own fields does not overwrite the approved answers", result.status === "submitted" && /Taylor Nguyen/.test(at.lastBody) && !/WRONG PARSED NAME/.test(at.lastBody), JSON.stringify(result) + at.lastBody.slice(0, 300));
  },
  async ({ at, check }) => {
    const withLocation = pack("http://127.0.0.1:" + at.port + "/form-location");
    withLocation.fields.push({ fieldName: "location", label: "Current location", type: "text", required: true, value: "Melbourne, VIC", options: [] });
    const result = await runApplyAgent({ pack: withLocation, profile, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a place search is answered by picking the matching suggestion", result.status === "submitted" && /selectedLocation"\r\n\r\nMelbourne, Victoria, AUS/.test(at.lastBody), JSON.stringify(result) + at.lastBody.slice(-300));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-extra", "submit");
    check("a required field the answers do not cover stops the agent", result.status === "blocked" && /Years of experience/i.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-login", "submit");
    check("a sign-in wall stops the agent", result.status === "blocked" && /sign in/i.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-reject", "submit");
    check("a form that rejects the answers is reported, not retried", result.status === "failed" && at.received === 1, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-silent", "submit");
    check("no confirmation is reported as uncertain and is not retried", result.status === "uncertain" && at.received === 1, JSON.stringify(result));
  },
  async ({ check }) => {
    const result = await runApplyAgent({ pack: pack("http://127.0.0.1:1/form"), profile, mode: "submit", headless: true });
    check("the agent refuses a private address by default", result.status === "failed" && /public employer sites/.test(result.reason), JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const steps: string[] = [];
    const result = await run("/form-steps", "submit", { onStep: (step: string) => void steps.push(step) });
    check("a three-page form is followed to the end and sent once", result.status === "submitted" && at.received === 1 && steps.includes("Went on to page 3"), JSON.stringify(result) + steps.join("|"));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-steps", "check");
    check("a check never sends a page of a form to the employer", result.status === "blocked" && /only opens once this one is sent/.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-spa", "submit");
    check("a later step with an unanswered required field stops before anything is sent", result.status === "blocked" && result.pressed === false && /Years of experience/.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const asked: string[] = [];
    const result = await run("/form-spa", "submit", { answerOpen: async (fields: Array<{ label: string }>) => { asked.push(...fields.map((field) => field.label)); return [{ label: fields[0].label, value: "6" }]; } });
    check("an open required field is worked out and filled", result.status === "submitted" && asked.length === 1 && /years=6/.test(at.lastBody), JSON.stringify(result) + asked.join("|") + at.lastBody);
  },
  async ({ at, run, check }) => {
    const result = await run("/form-frame", "submit");
    check("a form inside a frame is filled and sent", result.status === "submitted" && at.received === 1 && /Taylor Nguyen/.test(at.lastBody), JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/form-shadow", "submit", { answerOpen: async (fields: Array<{ label: string }>) => fields.map((field) => ({ label: field.label, value: "6" })) });
    check("a form inside a shadow root is filled and sent", result.status === "submitted" && at.received === 1 && /Taylor/.test(at.lastBody) && /years=6/.test(at.lastBody), JSON.stringify(result) + at.lastBody);
  },
  async ({ at, run, check }) => {
    const result = await run("/form", "submit", { beforeSubmit: async () => ({ ok: false, reason: "Already applied." }) });
    check("a posting that may not be submitted is never sent", result.status === "blocked" && result.reason === "Already applied." && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/form", "submit", { resumePdf: Buffer.from("%PDF-1.4 approved-resume-bytes") });
    check("the approved resume file is the one that is sent", result.status === "submitted" && /approved-resume-bytes/.test(at.lastBody), JSON.stringify(result));
  },
  async ({ check }) => {
    for (const host of ["www.linkedin.com", "au.seek.com", "www.seek.com.au", "au.indeed.com"]) {
      const result = await runApplyAgent({ pack: pack(`https://${host}/jobs/1`), profile, mode: "submit", headless: true });
      check(`${host} is handed to the applicant and never opened`, result.status === "blocked" && result.stop === "refused", JSON.stringify(result));
    }
  },
  async ({ at, run, check }) => {
    const browser = await openBrowser();
    const context = await browser.newContext();
    let tab: Page | null = null;
    const first = await run("/form-late-login", "submit", { context, onHold: (page: Page) => { tab = page; } });
    const held = tab as Page | null;
    check("a sign-in page stays open for the applicant", first.held === true && first.stop === "wall" && Boolean(held) && !held?.isClosed(), JSON.stringify(first));
    if (held) {
      await showNotice(held, "Sign in, then leave this tab open.");
      check("the note on the tab is not read as part of the page", !(await inspectHeldPage(held)).confirmation && (await inspectHeldPage(held)).blockers.length > 0);
      await held.getByRole("button", { name: "Enter" }).click();
      check("the agent can see that the sign-in is done", (await inspectHeldPage(held)).blockers.length === 0);
      const second = await run("/form-late-login", "submit", { context, resume: { page: held, filled: false }, onHold: () => undefined });
      check("the agent carries on in the same tab and sends it once", second.status === "submitted" && at.received === 1, JSON.stringify(second));
    }
    await browser.close();
  },
  async ({ at, run, check }) => {
    const browser = await openBrowser();
    const context = await browser.newContext();
    let tab: Page | null = null;
    const result = await run("/form", "check", { context, onHold: (page: Page) => { tab = page; } });
    const held = tab as Page | null;
    await held?.getByRole("button", { name: "Submit application" }).click();
    await held?.waitForLoadState();
    check("after a check, the applicant can press Submit in the open tab", result.status === "ready" && at.received === 1 && Boolean(held && (await inspectHeldPage(held)).confirmation), JSON.stringify(result) + at.received);
    await browser.close();
  },
];

// Pages that once misled the agent: it sent twice, sent by mistake, sent the wrong answer, or believed something was sent that was not.
const CONTACT = `<label for="name">Full name *</label><input id="name" name="name" required><label for="email">Email *</label><input id="email" name="email" required>`;
const SUBMIT = "<button>Submit application</button>";
const LEVELS = ["Beginner", "Advanced"];
const levels = (name: string, question: string) => `<fieldset><legend>${question} *</legend>${LEVELS.map((level) => `<label><input type="radio" name="${name}" value="${level}" required> ${level}</label>`).join("")}</fieldset>`;
const HEAD_PAGE = `<!doctype html><html><body><h1>Backend Engineer</h1>`;
const TRICKY: Record<string, string> = {
  "/t-intro": `<p>Thank you for your interest in Mock Co. Your application will be reviewed.</p><form novalidate method="post" action="/apply">${CONTACT}<p id="m"></p>${SUBMIT}</form><script>document.forms[0].onsubmit=function(e){e.preventDefault();document.getElementById('m').textContent='Postcode needs four digits'}</script>`,
  "/t-alert": `<div role="alert">Please select your cookie preferences.</div><form id="f">${CONTACT}${SUBMIT}</form><script>f.onsubmit=function(e){e.preventDefault();fetch('/slow-apply',{method:'POST',body:new URLSearchParams(new FormData(f))})}</script>`,
  "/t-continue-sends": `<form method="post" action="/careers/send">${CONTACT}<button>Continue</button></form>`,
  "/t-continue-gap": `<form method="post" action="/t-gap-next">${CONTACT}<button>Continue</button></form>`,
  // A required transcript next to the resume: the resume goes only to the resume field, and the transcript is a gap the applicant hears about.
  "/t-transcript": page(`<label for="transcript">Academic transcript *</label><input id="transcript" name="transcript" type="file" required>`),
  // One unlabelled file input on its own is the resume field.
  "/t-one-file": `<form method="post" action="/apply">${CONTACT}<input type="file" name="upload" required>${SUBMIT}</form>`,
  // Ashby: an autofill box and a required resume field, both for the resume.
  "/t-ashby-autofill": `<form method="post" action="/apply">${CONTACT}<label for="af">Autofill from resume</label><input id="af" name="af" type="file"><label for="rs">Resume *</label><input id="rs" name="rs" type="file" required>${SUBMIT}</form>`,
  // Resume fields under the labels people actually use.
  "/t-resume-labels": `<form method="post" action="/apply">${CONTACT}<label for="r1">Upload your resume/CV *</label><input id="r1" name="r1" type="file" required><label for="r2">Curriculum vitae *</label><input id="r2" name="r2" type="file" required><label for="r3">Attach resume *</label><input id="r3" name="r3" type="file" required>${SUBMIT}</form>`,
  "/t-continue-posts": `<div id="x">${CONTACT}<button type="button" onclick="fetch('/api/candidates',{method:'POST',body:document.getElementById('email').value}).finally(function(){x.innerHTML='<p>All done.</p>'})">Continue</button></div>`,
  "/t-levels": `<form method="post" action="/apply">${CONTACT}${levels("sql", "SQL level")}${levels("go", "Go level")}${SUBMIT}</form>`,
  "/t-footer": `<p>You will build our paywall.</p><form method="post" action="/apply">${CONTACT}${SUBMIT}</form><footer><form method="post" action="/newsletter"><label for="nl">Newsletter email</label><input id="nl" name="nl"><button>Submit</button></form></footer>`,
  "/t-shadow-captcha": `<form method="post" action="/apply">${CONTACT}<div id="h"></div>${SUBMIT}</form><script>h.attachShadow({mode:'open'}).innerHTML='<iframe title="reCAPTCHA" src="about:blank?recaptcha" width="300" height="78"></iframe>'</script>`,
  "/t-ticked": `<form method="post" action="/apply">${CONTACT}<label><input type="checkbox" name="offers" checked> Send me marketing emails</label><label><input type="checkbox" name="crim" checked> I have no criminal convictions</label>${SUBMIT}</form>`,
  "/t-offers": `<form method="post" action="/apply">${CONTACT}<label><input type="checkbox" name="offers" checked> Send me marketing emails</label>${SUBMIT}</form>`,
  "/t-dropdown": `<form method="post" action="/apply">${CONTACT}<div id="dl">Level *</div><div role="combobox" tabindex="0" aria-labelledby="dl" aria-required="true" id="dd">Select...</div><ul id="ul" role="listbox" hidden><li role="option" onclick="pick(this)">Male</li><li role="option" onclick="pick(this)">Female</li></ul><input type="hidden" id="hv" name="level">${SUBMIT}</form><script>dd.onclick=function(){ul.hidden=false};function pick(o){dd.textContent=o.textContent;hv.value=o.textContent;ul.hidden=true}</script>`,
};
const answer = (fieldName: string, label: string, value: string, options: string[]) => ({ fieldName, label, type: "select", required: true, value, options });
const withFields = (at: Case, path: string, ...fields: ReturnType<typeof answer>[]) => { const url = `http://127.0.0.1:${at.port}${path}`; const base = pack(url); return { ...base, fields: [...base.fields.slice(0, 2), ...fields] } as AutofillPack; };

const contactOnly = (url: string): AutofillPack => { const base = pack(url); return { ...base, fields: base.fields.slice(0, 2) }; };
CASES.push(
  async ({ at, run, check }) => {
    const result = await run("/t-transcript", "check");
    check("a required transcript the approved answers do not cover is a gap, not filled with the resume", result.status === "blocked" && result.missing.some((label) => /transcript/i.test(label)) && at.received === 0, JSON.stringify(result).slice(0, 400));
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: contactOnly(`http://127.0.0.1:${at.port}/t-one-file`), profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a single file input with no label takes the resume", result.status === "ready", JSON.stringify(result).slice(0, 400));
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: contactOnly(`http://127.0.0.1:${at.port}/t-ashby-autofill`), profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("an Ashby autofill box and a required resume field both take the resume, and the check passes", result.status === "ready", JSON.stringify(result).slice(0, 400));
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: contactOnly(`http://127.0.0.1:${at.port}/t-resume-labels`), profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("resume fields labelled CV, Curriculum vitae or Attach resume take the resume", result.status === "ready", JSON.stringify(result).slice(0, 400));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-intro", "submit");
    check("an introduction that thanks for the interest is not a confirmation, and a form that sent nothing says so", result.status === "failed" && at.received === 0 && /nothing was sent/i.test(result.reason), JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-alert", "submit");
    check("a banner that was already on the page is not a rejection", result.status === "uncertain" && at.received === 1, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-continue-sends", "submit");
    check("a Continue that may have sent the application is never reported as not sent", result.status === "uncertain" && result.pressed === true && at.received === 1, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-continue-gap", "submit");
    check("a Continue that sent the details, then a gap, is uncertain, not not-sent, and says it may have been received", result.status === "uncertain" && result.pressed === true && at.received === 1 && /may have/i.test(result.reason), JSON.stringify(result) + at.received);
  },
  async ({ at, run, check }) => {
    const result = await run("/t-continue-posts", "check");
    check("a check never lets Continue post the applicant's details", result.status === "blocked" && at.received === 0, JSON.stringify(result) + at.received);
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: withFields(at, "/t-levels", answer("sql", "SQL level", "Advanced", LEVELS), answer("go", "Go level", "Beginner", LEVELS)), profile, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("two questions with the same choices keep their own answers", result.status === "submitted" && /sql=Advanced/.test(at.lastBody) && /go=Beginner/.test(at.lastBody), at.lastBody + JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-footer", "submit");
    check("the application's Submit is pressed, not the newsletter's, and the word paywall stops nothing", result.status === "submitted" && at.received === 1 && /name=Taylor/.test(at.lastBody), at.lastBody + JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-shadow-captcha", "submit");
    check("a CAPTCHA inside a shadow root stops the agent", result.status === "blocked" && /CAPTCHA/.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-ticked", "submit");
    check("a declaration the page had ticked in advance is left for the applicant", result.status === "blocked" && /criminal convictions/.test(result.reason) && at.received === 0, JSON.stringify(result));
  },
  async ({ at, run, check }) => {
    const result = await run("/t-offers", "submit");
    check("marketing the page had ticked in advance is unticked", result.status === "submitted" && !/offers/.test(at.lastBody), at.lastBody + JSON.stringify(result));
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: withFields(at, "/t-dropdown", answer("", "Level", "Male", ["Male", "Female"])), profile, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a drop-down drawn by the page gets the exact choice", result.status === "submitted" && /level=Male/.test(at.lastBody), at.lastBody + JSON.stringify(result));
    const without = await runApplyAgent({ pack: withFields(at, "/t-dropdown"), profile, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a required drop-down with no answer is never sent empty", without.status === "blocked" && at.received === 1, JSON.stringify(without));
  },
  async ({ at, run, check }) => {
    let asked = 0;
    const result = await run("/form-steps", "submit", { beforeSubmit: async () => (++asked < 3 ? { ok: true } : { ok: false, reason: "You stopped the run." }) });
    // Next on the first page posts the applicant's details to the employer, so the stop after it is uncertain, never "not sent". Nothing was submitted.
    check("a stop after an earlier Next that posted the details is uncertain, and no application arrives", result.status === "uncertain" && result.pressed === true && /You stopped the run\./.test(result.reason) && at.received === 0, JSON.stringify(result) + asked);
  },
  async ({ at, check }) => {
    await runApplyAgent({ pack: pack(`http://127.0.0.1:${at.port}/form`), profile: { ...profile, name: "Nguyễn Thị Ánh Đào" }, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("letters of every language stay in the resume's file name", Buffer.from(at.lastBody, "latin1").toString("utf8").includes("Nguyễn Thị Ánh Đào - Resume.pdf"), JSON.stringify(at.lastBody.match(/filename="[^"]*"/g)));
  },
);

// Pages for the gap, pre-picked and resume-label cases below. Each one is a local form that counts what arrives, as the others do.
Object.assign(TRICKY, {
  // A file field named for both the resume and the cover letter takes the resume, because "resume" comes first.
  "/t-resume-and-cover": `<form method="post" action="/apply" enctype="multipart/form-data">${CONTACT}<label for="rc">Resume and cover letter *</label><input id="rc" name="rc" type="file" required>${SUBMIT}</form>`,
  "/t-resume-cv-and-cover": `<form method="post" action="/apply" enctype="multipart/form-data">${CONTACT}<label for="rc">Resume/CV and cover letter *</label><input id="rc" name="rc" type="file" required>${SUBMIT}</form>`,
  // "Cover letter" comes first, so the field is a cover letter field and the resume is not attached to it.
  "/t-cover-and-resume": `<form method="post" action="/apply" enctype="multipart/form-data">${CONTACT}<label for="cl">Cover letter and resume *</label><input id="cl" name="cl" type="file" required>${SUBMIT}</form>`,
  // The employer ticked "Yes" in advance. The applicant's answer is "No", saved on their account, and no approved answer covers the question.
  "/t-picked-saved": `<form method="post" action="/apply">${CONTACT}<fieldset><legend>Will you now or in the future require sponsorship? *</legend><label><input type="radio" name="spon" value="Yes" checked required> Yes</label><label><input type="radio" name="spon" value="No" required> No</label></fieldset>${SUBMIT}</form>`,
  // The same pre-picked answer, with the applicant's approved answer for it in the pack.
  "/t-picked-pack": `<form method="post" action="/apply">${CONTACT}<fieldset><legend>Will you now or in the future require sponsorship? *</legend><label><input type="radio" name="spon" value="Yes" checked required> Yes</label><label><input type="radio" name="spon" value="No" required> No</label></fieldset>${SUBMIT}</form>`,
  // The "No" choice is disabled, so the pre-picked "Yes" cannot be replaced: nothing may be sent with it.
  "/t-picked-stuck": `<form method="post" action="/apply">${CONTACT}<fieldset><legend>Will you now or in the future require sponsorship? *</legend><label><input type="radio" name="spon" value="Yes" checked required> Yes</label><label><input type="radio" name="spon" value="No" disabled required> No</label></fieldset>${SUBMIT}</form>`,
  // Pre-picked with no answer of the applicant's anywhere: the agent stops, as before.
  "/t-picked-none": `<form method="post" action="/apply">${CONTACT}<fieldset><legend>Will you now or in the future require sponsorship? *</legend><label><input type="radio" name="spon" value="Yes" checked required> Yes</label><label><input type="radio" name="spon" value="No" required> No</label></fieldset>${SUBMIT}</form>`,
  // A marketing box the employer ticked, which the applicant declined in their answers.
  "/t-ticked-declined": `<form method="post" action="/apply">${CONTACT}<label><input type="checkbox" name="offers" checked> Send me marketing emails</label>${SUBMIT}</form>`,
  // A required choice question with no approved answer, asked as a plain list of radio buttons (no fieldset, the question is a paragraph).
  "/t-choice-open": `<form method="post" action="/apply">${CONTACT}<p>Do you have experience with Python? *</p><ul><li><label><input type="radio" name="py" value="Yes" required> Yes</label></li><li><label><input type="radio" name="py" value="No"> No</label></li></ul>${SUBMIT}</form>`,
  // A required work-rights question the applicant never answered: it is never written, whatever the model says.
  "/t-choice-sensitive": `<form method="post" action="/apply">${CONTACT}<p>Are you legally authorized to work in Australia? *</p><ul><li><label><input type="radio" name="wr" value="Yes" required> Yes</label></li><li><label><input type="radio" name="wr" value="No"> No</label></li></ul>${SUBMIT}</form>`,
});

const PYTHON_PROFILE = { name: "Taylor Nguyen", email: "taylor@example.com", phone: "0400 123 456", skills: "Python, FastAPI", experiences: [{ companyName: "Northwind Analytics", role: "Software Engineer", summary: "Built Python APIs." }] } as never;
const JOB = { title: "Backend Engineer", company: "Mock Co", location: "Melbourne", url: "", applyUrl: "", descriptionText: "Backend Engineer. Python experience." };
/** A fake model: it drafts "Yes" for the first question and says the check supports it. Every prompt it is shown is recorded. */
const fakeModel = (seen: string[], drafted: string, verdict = "supported"): JsonGenerate => async (prompt) => {
  seen.push(prompt);
  if (prompt.startsWith("You check answers")) return { checks: [{ n: 1, verdict, evidence: verdict === "supported" ? PYTHON_PROFILE.skills : "" }] };
  return { answers: [{ id: "q1", value: drafted, confidence: 0.9 }] };
};
const contactRun = (at: Case, path: string, extra: Partial<Parameters<typeof runAgent>[0]> = {}, fields: AutofillPack["fields"] = []) => {
  const base = pack(`http://127.0.0.1:${at.port}${path}`);
  return runApplyAgent({ pack: { ...base, fields: [...base.fields.slice(0, 2), ...fields] }, profile, mode: "submit", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000, ...extra });
};
const sponsorshipField = (value: string) => ({ fieldName: "spon", label: "Will you now or in the future require sponsorship?", type: "select" as const, required: true, value, options: ["Yes", "No"] });
const SPONSORSHIP_QUESTION = "Will you now or in the future require sponsorship?";

CASES.push(
  // Item 4: a resume-and-cover-letter field takes the resume.
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-resume-and-cover");
    check("a file field labelled 'Resume and cover letter' gets the resume, not the cover letter", result.status === "submitted" && at.received === 1 && /Resume\.pdf/.test(at.lastBody) && !/Cover Letter\.pdf/.test(at.lastBody), JSON.stringify(result).slice(0, 300) + at.lastBody.match(/filename="[^"]*"/g));
  },
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-resume-cv-and-cover");
    check("a file field labelled 'Resume/CV and cover letter' gets the resume", result.status === "submitted" && at.received === 1 && /Resume\.pdf/.test(at.lastBody) && !/Cover Letter\.pdf/.test(at.lastBody), JSON.stringify(result).slice(0, 300) + at.lastBody.match(/filename="[^"]*"/g));
  },
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-cover-and-resume");
    check("a file field whose label starts with 'Cover letter' gets the cover letter and never the resume", result.status === "submitted" && at.received === 1 && /Cover Letter\.pdf/.test(at.lastBody) && !/Resume\.pdf/.test(at.lastBody), JSON.stringify(result).slice(0, 300) + at.lastBody.match(/filename="[^"]*"/g));
  },
  // Item 2: a pre-picked answer is replaced with the applicant's own answer, and the replacement is read back.
  async ({ at, check }) => {
    const added: Array<{ label: string; value: string; source: string }> = [];
    const memory = [{ questionPattern: SPONSORSHIP_QUESTION, answer: "No" }];
    const result = await contactRun(at, "/t-picked-saved", {
      answerPicked: (fields: Array<{ label: string; type: string; options: string[] }>) => savedOpenAnswers({ fields, profile: PYTHON_PROFILE, preferences: EMPTY_PREFERENCES, memory, job: JOB }),
      onAnswered: (answer: { label: string; value: string; source: string }) => void added.push(answer),
    });
    check("a pre-picked answer is replaced with the applicant's saved answer, which is sent", result.status === "submitted" && at.received === 1 && /spon=No/.test(at.lastBody) && added.some((a) => a.value === "No" && a.source === "saved"), JSON.stringify(result).slice(0, 300) + JSON.stringify(added));
  },
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-picked-pack", {}, [sponsorshipField("No")]);
    check("a pre-picked answer is replaced with the applicant's approved answer, and the form takes it", result.status === "submitted" && at.received === 1 && /spon=No/.test(at.lastBody), JSON.stringify(result).slice(0, 300) + at.lastBody.match(/name="spon"[\s\S]{0,30}/));
  },
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-picked-stuck", {}, [sponsorshipField("No")]);
    check("a pre-picked answer that cannot be replaced stops the agent before anything is sent", result.status === "blocked" && at.received === 0 && /sponsorship/.test(result.reason), JSON.stringify(result).slice(0, 300));
  },
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-picked-none", { answerPicked: async () => [] });
    check("a pre-picked answer with no answer of the applicant's still stops the agent", result.status === "blocked" && at.received === 0 && /already picked/.test(result.reason), JSON.stringify(result).slice(0, 300));
  },
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-ticked-declined", {}, [{ fieldName: "offers", label: "Send me marketing emails", type: "boolean", required: false, value: "No", options: [] } as never]);
    check("a marketing box the page ticked is unticked when the applicant declined it", result.status === "submitted" && !/offers/.test(at.lastBody), JSON.stringify(result).slice(0, 300) + at.lastBody.slice(0, 200));
  },
  // Item 1: a required choice with no approved answer is written from the profile, checked, and entered; a sensitive one is never written.
  async ({ at, check }) => {
    const seen: string[] = [];
    const added: Array<{ label: string; value: string; source: string }> = [];
    const result = await contactRun(at, "/t-choice-open", {
      answerOpen: async (fields: Parameters<typeof answerOpenFields>[0]["fields"]) => answerOpenFields({ fields, profile: PYTHON_PROFILE, preferences: EMPTY_PREFERENCES, memory: [], job: JOB, mayWrite: mayWriteOpenAnswers("submit"), generate: fakeModel(seen, "Yes") }),
      onAnswered: (answer: { label: string; value: string; source: string }) => void added.push(answer),
    });
    check("a required radio choice the profile backs is written, checked and sent, and recorded", result.status === "submitted" && at.received === 1 && /py=Yes/.test(at.lastBody) && added.some((a) => a.value === "Yes" && a.source === "written"), JSON.stringify(result).slice(0, 300) + JSON.stringify(added) + at.lastBody.slice(0, 200));
  },
  async ({ at, check }) => {
    const seen: string[] = [];
    const result = await contactRun(at, "/t-choice-sensitive", {
      answerOpen: async (fields: Parameters<typeof answerOpenFields>[0]["fields"]) => answerOpenFields({ fields, profile: PYTHON_PROFILE, preferences: EMPTY_PREFERENCES, memory: [], job: JOB, mayWrite: true, generate: fakeModel(seen, "Yes") }),
    });
    check("a work-rights question with no answer of the applicant's is never written, and stops the agent", result.status === "blocked" && at.received === 0 && seen.every((prompt) => !/legally authorized/i.test(prompt)), JSON.stringify(result).slice(0, 300));
  },
  async ({ at, check }) => {
    const seen: string[] = [];
    const result = await contactRun(at, "/t-choice-open", {
      answerOpen: async (fields: Parameters<typeof answerOpenFields>[0]["fields"]) => answerOpenFields({ fields, profile: PYTHON_PROFILE, preferences: EMPTY_PREFERENCES, memory: [], job: JOB, mayWrite: true, generate: fakeModel(seen, "Yes", "unsure") }),
    });
    check("a written choice the check cannot back stays a gap", result.status === "blocked" && at.received === 0 && /Do you have experience with Python/.test(result.reason), JSON.stringify(result).slice(0, 300));
  },
);

// Pages for the hand-over and the read-back cases. Ashby's Yes/No buttons: `clears` is whether choosing one lets go of the other, as Ashby's own script does.
const ashbyYesNo = (clears: boolean) => `<script>function pickOption(b){${clears ? "b.parentElement.querySelectorAll('button[data-option]').forEach(function(x){x.setAttribute('aria-pressed','false');x.style.background='transparent';});" : ""}b.setAttribute('aria-pressed','true');b.style.background='#1d1b3e';}</script><div><div>Will you now or in the future require visa sponsorship to work in Australia?*</div><div><button type="button" data-option="yes" aria-pressed="true" style="background:#1d1b3e" onclick="pickOption(this)">Yes</button><button type="button" data-option="no" aria-pressed="false" style="background:transparent" onclick="pickOption(this)">No</button></div></div>`;
Object.assign(TRICKY, {
  // An Apply link that opens the job board in this tab, or in a new tab.
  "/t-apply-board": `<a href="https://www.linkedin.com/jobs/apply">Apply</a>`,
  "/t-apply-popup": `<a href="https://www.linkedin.com/jobs/apply" target="_blank">Apply</a>`,
  // A form whose Submit posts to the job board.
  "/t-submit-board": `<form method="post" action="https://www.linkedin.com/jobs/submit">${CONTACT}${SUBMIT}</form>`,
  // Next sends the details here, and the page it opens moves on to the job board.
  "/t-next-board": `<form method="post" action="/t-handover-next">${CONTACT}<button>Next</button></form>`,
  // A stepper that reads "Application complete" after Submit, while the form still has its Submit button.
  "/t-progress": `<ol><li class="current">Review</li></ol><form method="post" action="/apply">${CONTACT}${SUBMIT}</form>`,
  "/t-yesno-stuck": `${CONTACT}${ashbyYesNo(false)}${SUBMIT}`,
  "/t-yesno-clears": `${CONTACT}${ashbyYesNo(true)}${SUBMIT}`,
});

const ASHBY_PACK_FIELD = { fieldName: "sponsor_ashby", label: "Will you now or in the future require visa sponsorship to work in Australia?", type: "select" as const, required: true, value: "No", options: ["Yes", "No"] };
/** Runs a case in a browser of its own, where the job board's pages are served from this machine too, and counts what reaches the board. */
const boardRun = async (at: Case, path: string, mode: "check" | "submit") => {
  const browser = await openBrowser();
  const context = await browser.newContext();
  const board: string[] = [];
  await context.route("https://www.linkedin.com/**", (route) => {
    const request = route.request();
    board.push(`${request.method()} ${new URL(request.url()).pathname}`);
    // The job board's own form, which would take the application if the agent went on.
    return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body><h1>Backend Engineer</h1><form method="post" action="http://127.0.0.1:${at.port}/apply">${CONTACT}${SUBMIT}</form></body></html>` });
  });
  try {
    const result = await runApplyAgent({ pack: pack(`http://127.0.0.1:${at.port}${path}`), profile, mode, headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000, context });
    return { result, board };
  } finally {
    await browser.close();
  }
};

CASES.push(
  // Item 1: the job board is checked after every Apply click, popup and page change, and before each Continue or Submit.
  async ({ at, check }) => {
    const { result, board } = await boardRun(at, "/t-apply-board", "submit");
    check("an Apply link that opens a job board in this tab is refused and nothing is sent", result.stop === "refused" && result.status === "blocked" && !at.posts.includes("/apply") && board.length >= 1, JSON.stringify(result).slice(0, 300) + JSON.stringify(at.posts));
  },
  async ({ at, check }) => {
    const { result } = await boardRun(at, "/t-apply-popup", "submit");
    check("an Apply link that opens a job board in a new tab is refused and nothing is sent", result.stop === "refused" && !at.posts.includes("/apply"), JSON.stringify(result).slice(0, 300) + JSON.stringify(at.posts));
  },
  async ({ at, check }) => {
    const { result, board } = await boardRun(at, "/t-next-board", "submit");
    check("a Continue that lands on a job board stops the agent before anything else is sent", result.stop === "refused" && !at.posts.includes("/apply") && !board.some((entry) => entry.startsWith("POST")), JSON.stringify(result).slice(0, 300) + JSON.stringify(at.posts) + JSON.stringify(board));
  },
  async ({ at, check }) => {
    const { result, board } = await boardRun(at, "/t-submit-board", "submit");
    check("a Submit whose form posts to a job board is refused before the press", result.stop === "refused" && !board.some((entry) => entry.startsWith("POST")) && !at.posts.includes("/t-submit-board"), JSON.stringify(result).slice(0, 300) + JSON.stringify(board));
  },
  // Item 5: a progress label is not a confirmation while the page still has its Submit button.
  async ({ at, check }) => {
    const result = await contactRun(at, "/t-progress");
    check("a stepper that reads 'Application complete' beside a Submit button is not read as confirmation", result.status !== "submitted", JSON.stringify(result).slice(0, 300));
  },
  // Item 5: an Ashby Yes/No question is read back after it is set, as a radio is.
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: { ...pack(`http://127.0.0.1:${at.port}/t-yesno-stuck`), fields: [...pack(`http://127.0.0.1:${at.port}/t-yesno-stuck`).fields, ASHBY_PACK_FIELD] }, profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a pre-pressed Yes that stays pressed after No is chosen blocks the check", result.status === "blocked" && /sponsorship/i.test(result.reason), JSON.stringify(result).slice(0, 300));
  },
  async ({ at, check }) => {
    const result = await runApplyAgent({ pack: { ...pack(`http://127.0.0.1:${at.port}/t-yesno-clears`), fields: [...pack(`http://127.0.0.1:${at.port}/t-yesno-clears`).fields, ASHBY_PACK_FIELD] }, profile, mode: "check", headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000 });
    check("a pre-pressed Yes that is replaced by No passes the check", result.status === "ready", JSON.stringify(result).slice(0, 300));
  },
);

const AT_ONCE = 4;

async function main() {
  const queue = [...CASES];
  const failures: unknown[] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const at: Case = { port: 0, received: 0, lastBody: "", posts: [] };
      const server = formServer(at);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      at.port = (server.address() as { port: number }).port;
      const run: Tools["run"] = (path, mode, extra = {}) => runApplyAgent({ pack: pack(`http://127.0.0.1:${at.port}${path}`), profile, mode, headless: true, allowLocalUrls: true, confirmTimeoutMs: 3000, ...extra });
      const check: Tools["check"] = (name, ok, detail = "") => {
        console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : ` ${detail}`}`);
        if (!ok) process.exitCode = 1;
      };
      await next({ at, run, check }).catch((error) => failures.push(error));
      server.closeAllConnections();
      server.close();
    }
  }));
  for (const failure of failures) console.error(failure);
  if (failures.length) process.exitCode = 1;
}

void main();
