// Local apply agent: opens an approved application's real employer form in a browser the applicant's own machine runs,
// fills it from the approved pack, checks that nothing required is left, and only then (when the applicant has chosen
// to) presses Submit and reads the employer's confirmation. It is local-only: a serverless host cannot keep a browser.
//
// It never works around a protection. A CAPTCHA, a login wall, an access block, a required field it cannot fill or a
// form that rejects the answers all stop it, and the application is handed back to the applicant with the reason.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Browser, BrowserContext, ElementHandle, Frame, Locator, Page, Request, Response, Route } from "playwright";
import type { Profile } from "@/lib/models/User";
import { safeHttpUrl } from "./ats";
import { guardBrowserContext } from "@/lib/net/browser-guard";
import { isPublicHttpUrl } from "@/lib/net/public-url";
import { AUTOFILL_FUNCTION } from "./autofill-script";
import { detectAutomationBlockers } from "./browser";
import type { AutofillPack } from "./pack";
import { fillField, same } from "./fill-field";
import { classifyQuestion, isOptionalContact, isPersonalDeclarationQuestion, isSensitiveCategory } from "./questions";
import { isSubmitRequest, SUBMIT_GUARD_INIT_SCRIPT } from "./submit-guard";
import { periodText } from "@/lib/period";

export type AgentMode = "check" | "submit";
export type AgentStatus = "submitted" | "ready" | "blocked" | "failed" | "uncertain";
export type AgentResult = {
  status: AgentStatus;
  reason: string;
  filled: number;
  total: number;
  /** Required fields that are still empty when the agent stopped. */
  missing: string[];
  url: string;
  /** What the employer's page said after Submit. */
  confirmation?: string;
  screenshot?: string;
  /** Submit was pressed, or an earlier button turned out to send the application. False means nothing can have been sent. */
  pressed?: boolean;
  /** Why the agent stopped: a wall only the applicant can pass, a gap in the answers, or neither. */
  stop?: "wall" | "gap" | "refused";
  /** The tab was left open for the applicant. */
  held?: boolean;
};

/** A required control that is still empty, with enough of it to work out an answer. */
export type OpenField = { label: string; type: string; options: string[] };

/** The agent needs a browser on this machine, so it is off on a serverless host and off unless the applicant turned it on. */
export function isAgentEnabled() {
  return !process.env.VERCEL && process.env.AUTO_APPLY_AGENT === "true";
}

const CONFIRMATION = /\b(thank you for (?:applying|your application|submitting)|(?:your )?application (?:has been |was )?(?:successfully )?(?:received|submitted|sent|complete)|we(?:'|’)ve received your application|we have received your application|successfully submitted)\b/gi;
const NOT_RECEIVED = /\b(?:role|position|job|vacancy|posting|applications?)\b.{0,30}\b(?:(?:is|has|have|are)(?: now| been)* closed|no longer (?:available|open|accepting)|has been filled|expired)\b|\b(?:could not|couldn(?:'|’)t|was not|were not|failed to|unable to)\b.{0,30}\b(?:submit|send|process|receive)/i;
const CHALLENGE_TEXT = /verify (?:that )?you(?:'re|’re| are) (?:a )?human|i(?:'|’)m not a robot|are you a robot|complete the security check/i;
const FORM_ERROR = /\b(this field is required|is required|please (?:enter|select|complete|fill|provide|choose|upload)|must be (?:filled|provided|selected)|invalid (?:email|phone|value|format))\b/i;

/**
 * The words of the page that prove the employer received the application. Empty when it has not said so. Words that were already there before the
 * button was pressed (`before`) prove nothing, and "thank you for your interest" never does: it also opens adverts, rejections and closed jobs.
 */
export function confirmationIn(text: string, before = "") {
  if (NOT_RECEIVED.test(text)) return "";
  const old = before.toLowerCase();
  return [...text.matchAll(CONFIRMATION)].map((hit) => hit[0]).find((hit) => !old.includes(hit.toLowerCase())) || "";
}

/** Why the agent must not go on with this page. A reCAPTCHA badge or a privacy line that names it is not a challenge. */
export function pageBlockers(text: string, url: string, challengeVisible: boolean) {
  const out = new Set<string>();
  if (challengeVisible || CHALLENGE_TEXT.test(text)) out.add("captcha");
  for (const blocker of detectAutomationBlockers(text, url)) if (blocker === "platform_login_required" || blocker === "employer_login_required") out.add(blocker);
  // The word alone is often part of the job ("you will build our paywall").
  if (/\b(?:subscribe|become a member|upgrade your (?:plan|account))\b.{0,60}\b(?:to|and) (?:continue|read|view|unlock)\b/i.test(text)) out.add("paywall");
  if (/access denied|request blocked|unusual traffic|unusual activity|you have been blocked|access is temporarily restricted/i.test(text)) {
    // The site's own refusal is the real reason; a challenge frame on that page is part of the same wall.
    out.delete("captcha");
    out.add("automation_blocked");
  }
  return [...out];
}

export const BLOCKER_MESSAGES: Record<string, string> = {
  captcha: "The form asks for a CAPTCHA or human check. Open it and finish by hand.",
  platform_login_required: "The job board asks you to sign in first. Open it and sign in yourself.",
  employer_login_required: "The employer's site asks you to sign in first. Open it and sign in yourself.",
  paywall: "The page sits behind a paywall.",
  automation_blocked: "The site blocked automated access. Open it and apply by hand.",
};

export function blockerMessage(blockers: string[]) {
  return blockers.map((blocker) => BLOCKER_MESSAGES[blocker] || blocker).join(" ");
}

function esc(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] || char);
}

function sentences(value: string) {
  return value
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** A plain one-column resume built only from the profile, for forms that require a file. Nothing in it is written by a model. */
export function buildResumeHtml(profile: Partial<Profile>) {
  const contact = [profile.email, profile.phone, profile.linkedin, profile.website].filter(Boolean).map(esc).join(" · ");
  const experiences = (profile.experiences || [])
    .map((experience) => {
      const dates = periodText(experience.timeFrom, experience.timeTo);
      const bullets = sentences(experience.description || experience.summary || "").map((line) => `<li>${esc(line)}</li>`).join("");
      return `<section><h3>${esc(experience.role)}, ${esc(experience.companyName)}</h3><p class="meta">${esc([experience.location, dates].filter(Boolean).join(" · "))}</p>${bullets ? `<ul>${bullets}</ul>` : ""}</section>`;
    })
    .join("");
  const projects = (profile.projects || [])
    .map((project) => `<section><h3>${esc(project.name)}</h3><p>${esc(project.description || project.summary || "")}</p></section>`)
    .join("");
  const education = [profile.major, profile.school, profile.studyPeriod].filter(Boolean).map(esc).join(" · ");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(profile.name || "Resume")}</title><style>
body{font:11pt/1.4 Helvetica,Arial,sans-serif;color:#111;margin:0;padding:28pt 34pt}h1{font-size:20pt;margin:0 0 2pt}h2{font-size:11pt;letter-spacing:.08em;text-transform:uppercase;border-bottom:1px solid #999;margin:14pt 0 6pt;padding-bottom:2pt}h3{font-size:11pt;margin:8pt 0 0}p{margin:2pt 0}.meta{color:#555;font-size:10pt}ul{margin:3pt 0 0 14pt;padding:0}li{margin:1pt 0}
</style></head><body><h1>${esc(profile.name || "")}</h1><p>${contact}</p>${profile.profileSummary ? `<h2>Summary</h2><p>${esc(profile.profileSummary)}</p>` : ""}${profile.skills ? `<h2>Skills</h2><p>${esc(profile.skills)}</p>` : ""}${experiences ? `<h2>Experience</h2>${experiences}` : ""}${projects ? `<h2>Projects</h2>${projects}` : ""}${education ? `<h2>Education</h2><p>${education}</p>` : ""}${profile.languages ? `<h2>Languages</h2><p>${esc(profile.languages)}</p>` : ""}</body></html>`;
}

/** Finds elements through open shadow roots too, which is how SmartRecruiters and others build their forms. */
const DEEP = `var deep=function(sel,root){var out=[].slice.call((root||document).querySelectorAll(sel));[].slice.call((root||document).querySelectorAll('*')).forEach(function(n){if(n.shadowRoot)out=out.concat(deep(sel,n.shadowRoot));});return out;};`;

type PageState = { text: string; url: string; challenge: boolean; errors: string[]; invalid: number };

async function readState(page: Page | Frame): Promise<PageState> {
  return (await page.evaluate(`(function(){${DEEP}
    var visible=function(el){return !!(el&&(el.offsetWidth||el.offsetHeight||el.getClientRects().length));};
    // An invisible challenge frame (visibility hidden, zero opacity) or the reCAPTCHA badge (Greenhouse's invisible mode) is a background check, not a wall in front of the applicant.
    var shown=function(el){return visible(el)&&(el.checkVisibility?el.checkVisibility({checkVisibilityCSS:true,checkOpacity:true}):getComputedStyle(el).visibility!=='hidden');};
    var text=(document.body&&document.body.innerText)||'';
    var challenge=deep('iframe').some(function(f){var src=(f.getAttribute('src')||'')+' '+(f.getAttribute('title')||'');var r=f.getBoundingClientRect();return /captcha|turnstile|challenge/i.test(src)&&r.width>=100&&r.height>=40&&shown(f)&&!f.closest('.grecaptcha-badge');});
    var errors=[].slice.call(document.querySelectorAll('.error, .field-error, [class*="error"], [role="alert"]')).filter(visible).map(function(n){return (n.textContent||'').replace(/\\s+/g,' ').trim();}).filter(Boolean).slice(0,8);
    var invalid=[].slice.call(document.querySelectorAll('[aria-invalid="true"]')).filter(visible).length;
    // A solved check leaves its answer in the form; the box stays on the page but is no longer in the way.
    var solved=deep('[name="g-recaptcha-response"],[name="h-captcha-response"],[name="cf-turnstile-response"]').some(function(n){return !!n.value;});
    if(solved)challenge=false;
    return {text:text.slice(0,20000),url:location.href,challenge:challenge,errors:errors,invalid:invalid};
  })()`)) as PageState;
}

/** The page and, when the form sits in a frame, the frame's own text and errors. */
async function pageState(page: Page, form: Page | Frame = page): Promise<PageState> {
  const main = await readState(page);
  if (form === page || form === page.mainFrame()) return main;
  const inner = await readState(form).catch(() => null);
  return inner ? { text: `${main.text}\n${inner.text}`, url: main.url, challenge: main.challenge || inner.challenge, errors: [...main.errors, ...inner.errors], invalid: main.invalid + inner.invalid } : main;
}

/** Where the form is: the page itself, or the frame that holds more fields than it. */
async function findForm(page: Page): Promise<Page | Frame> {
  let best: Page | Frame = page;
  let most = await visibleFieldCount(page).catch(() => 0);
  for (const frame of page.frames()) {
    if (frame === page.mainFrame() || /captcha|turnstile|challenge/i.test(frame.url())) continue;
    const count = await visibleFieldCount(frame).catch(() => 0);
    if (count > most + 1) { best = frame; most = count; }
  }
  return best;
}

/** Visible form controls on the page. A job description page has almost none; the application form has many. */
async function visibleFieldCount(page: Page | Frame) {
  return (await page.evaluate(`(function(){${DEEP}return deep('input:not([type=hidden]):not([type=search]),textarea,select').filter(function(el){return !!(el.offsetWidth||el.offsetHeight);}).length;})()`)) as number;
}

/** Required controls with no value, by their on-page label. File inputs count as filled when the page shows the file's name. */
async function missingRequired(page: Page | Frame, resumeName: string): Promise<OpenField[]> {
  return (await page.evaluate(`(function(){${DEEP}
    var visible=function(el){return !!(el&&(el.offsetWidth||el.offsetHeight||el.getClientRects().length));};
    var label=function(el){var l=el.id&&(el.getRootNode().querySelector?el.getRootNode():document).querySelector('label[for="'+el.id+'"]');var t=(l&&l.textContent)||(el.closest('label')&&el.closest('label').textContent)||el.getAttribute('aria-label')||el.getAttribute('placeholder')||el.name||'field';return t.replace(/\\s+/g,' ').replace(/[✱*]/g,'').trim().slice(0,80);};
    var page=document.body.innerText||'';var name=${JSON.stringify(resumeName)};var out=[];var seen={};
    deep('input,select,textarea').forEach(function(el){
      if(el.type==='hidden'||el.disabled||(!visible(el)&&el.type!=='file'))return;
      var required=el.required||el.getAttribute('aria-required')==='true';if(!required)return;
      // A react-select keeps its input empty and shows the chosen option beside it; its hidden validation input has no label.
      var shell=el.closest('.select-shell,.select__container,[class*="select__control"],[class*="select-container"]')||(el.getAttribute('role')==='combobox'?el.closest('div[class*="select"]')&&el.closest('div[class*="select"]').parentElement:null);
      var chosen=shell&&shell.querySelector('[class*="single-value"],[class*="singleValue"],[class*="multi-value__label"]');
      if(chosen&&(chosen.textContent||'').trim())return;
      var empty=false;
      if(el.type==='checkbox'){var group=el.name?[].slice.call(document.querySelectorAll('input[type=checkbox]')).filter(function(c){return c.name===el.name;}):[el];if(group.length>1){if(seen['cb:'+el.name])return;seen['cb:'+el.name]=1;empty=!group.some(function(c){return c.checked;});}else empty=!el.checked;}
      else if(el.type==='radio'){if(seen[el.name])return;seen[el.name]=1;empty=![].slice.call(document.querySelectorAll('input[type=radio][name="'+el.name+'"]')).some(function(r){return r.checked;});}
      else if(el.type==='file')empty=!(el.files&&el.files.length)&&!(name&&page.indexOf(name)>=0);
      else empty=!String(el.value||'').trim();
      if(!empty)return;
      var options=el.tagName==='SELECT'?[].slice.call(el.options).filter(function(o){return o.value&&!o.disabled;}).map(function(o){return o.text.trim();}):[];
      var heading='';
      if(el.type==='radio'){
        options=deep('input[type=radio]').filter(function(r){return r.name===el.name;}).map(function(r){return label(r);});
        // A radio's own label is only its option. The question is the group's legend, or the text just before the group.
        var set=el.closest('fieldset,[role=radiogroup]');var legend=set&&(set.querySelector('legend')||(set.getAttribute('aria-labelledby')&&document.getElementById(set.getAttribute('aria-labelledby'))));
        var box=el.closest('ul,ol,div');var before=box&&box.previousElementSibling;
        heading=((legend||before||{}).textContent||'').replace(/\\s+/g,' ').replace(/[✱*]/g,'').trim().slice(0,160);
      }
      out.push({label:heading||label(el),type:el.tagName==='SELECT'?'select':el.type==='textarea'?'textarea':el.type||'text',options:options.slice(0,60)});
    });
    // A drop-down drawn without a form control: it is empty while it still shows its own prompt.
    deep('[role=combobox][aria-required=true]').forEach(function(el){
      if(/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)||!visible(el))return;
      if(/^$|^(-+|select|choose|please|pick)\\b/i.test((el.textContent||'').trim())||/^-+$/.test((el.textContent||'').trim())){var by=el.getAttribute('aria-labelledby');var head=by&&document.getElementById(by.split(/\\s+/)[0]);out.push({label:((head&&head.textContent)||label(el)).replace(/[✱*]/g,'').trim().slice(0,160),type:'select',options:[]});}
    });
    // A statement the employer had ticked in advance was cleared by the agent. It counts as open until someone ticks it.
    deep('input[data-cva-preset]').forEach(function(el){if(!el.checked&&!out.some(function(o){return o.label===label(el);}))out.push({label:label(el),type:'checkbox',options:[]});});
    return out;
  })()`)) as OpenField[];
}

const AU_STATE = /\b(?:vic|nsw|qld|wa|sa|tas|act|nt|victoria|new south wales|queensland|western australia|south australia|tasmania|australian capital territory|northern territory|australia)\b/i;

/** The country a required Country box should name, when the profile makes it plain (an Australian state or a +61 / 04 phone). Empty when unclear. */
export function inferCountry(profile: Partial<Profile>, location = ""): string {
  const place = location;
  if (AU_STATE.test(place)) return "Australia";
  const phone = String(profile.phone || "").replace(/[\s().-]/g, "");
  if (/^(?:\+?61|0061)\d{9}$/.test(phone) || /^04\d{8}$/.test(phone)) return "Australia";
  if (/\b(?:ho chi minh|hanoi|vietnam)\b/i.test(place) || /^\+84/.test(phone)) return "Vietnam";
  if (/\b(?:united states|usa|new york|california|texas)\b/i.test(place) || /^\+1\d{10}$/.test(phone)) return "United States";
  return "";
}

const LOCATION_LABEL = /\b(?:current )?location\b|\bcity\b|\bsuburb\b|where are you (?:currently )?(?:based|located|living)\b/i;
const STATE_NAMES: Record<string, string> = { vic: "victoria", nsw: "new south wales", qld: "queensland", wa: "western australia", sa: "south australia", tas: "tasmania", act: "australian capital territory", nt: "northern territory" };

/** How well a suggestion from a place autocomplete matches the applicant's location ("Melbourne, VIC" fits "Melbourne, Victoria, AUS"). */
export function locationOptionScore(option: string, wanted: string) {
  const norm = (text: string) => text.toLowerCase().replace(/[^a-z ,]+/g, " ").replace(/\s+/g, " ").trim();
  const text = norm(option);
  const parts = norm(wanted).split(",").map((part) => part.trim()).filter(Boolean);
  const city = parts[0] || "";
  if (!city || !text.includes(city)) return 0;
  let score = text.startsWith(city) ? 3 : 1;
  for (const part of parts.slice(1)) {
    const full = STATE_NAMES[part] || part;
    if (text.includes(full) || new RegExp(`\\b${part}\\b`).test(text)) score += 2;
  }
  if (/\b(?:aus|australia)\b/.test(text)) score += 1;
  return score;
}

const SUGGESTIONS = '.dropdown-location, [role="option"], .pac-item, [class*="autocomplete"] li, [class*="suggestion"] li, [class*="typeahead"] li';

/** A location box that offers a list of places only counts once a place is picked from it. Returns whether one was picked. */
async function pickLocation(page: Page | Frame, fieldName: string, label: string, value: string) {
  const byName = page.locator(`input[name="${fieldName.replace(/"/g, "")}"]`).first();
  const input = (await byName.count()) ? byName : page.getByLabel(new RegExp(label.slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")).first();
  if (!(await input.count())) return false;
  const city = value.split(",")[0].trim();
  await input.click();
  await input.fill("");
  await input.pressSequentially(city, { delay: 40 });
  const options = page.locator(SUGGESTIONS);
  // A plain text box shows nothing; a place search shows a spinner first and can take many seconds to answer.
  const started = await page.locator(`${SUGGESTIONS}, [class*="dropdown-loading"], [class*="loading-results"]`).first().waitFor({ state: "visible", timeout: 2000 }).then(() => true).catch(() => false);
  const listed = started ? await options.first().waitFor({ state: "visible", timeout: 15_000 }).then(() => true).catch(() => false) : false;
  if (!listed) {
    await input.fill(value);
    return false;
  }
  const texts = await options.allInnerTexts();
  const scores = texts.map((text) => locationOptionScore(text, value));
  const best = scores.indexOf(Math.max(...scores));
  if (best < 0 || scores[best] === 0) {
    await input.fill(value);
    return false;
  }
  await options.nth(best).click();
  return true;
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function typeIntoCombobox(page: Page | Frame, label: string, value: string) {
  const first = value.split(",")[0].trim();
  const target = page.getByRole("combobox", { name: new RegExp(literal(label.slice(0, 40)), "i") }).first();
  if (!first || !(await target.count())) return false;
  await target.click();
  const typed = await target.evaluate((node) => node.tagName === "INPUT");
  if (typed) await target.fill(first);
  await page.waitForTimeout(typed ? 900 : 300);
  // The exact choice first: "Male" is also inside "Female".
  for (const name of [new RegExp(`^\\s*${literal(value.trim())}\\s*$`, "i"), new RegExp(`^\\s*${literal(first.slice(0, 30))}(?![a-z])`, "i")]) {
    const option = page.getByRole("option").filter({ hasText: name, visible: true }).first();
    if (!(await option.count())) continue;
    await option.click({ timeout: 4_000 });
    return true;
  }
  return false;
}

const UPLOAD_BUSY = /parsing your resume|analy[sz]ing (?:your )?resume|autofilling|uploading|processing your (?:resume|file)/i;

/**
 * Attaches a plain resume built from the profile to the form's file field and waits until the form has taken it in. Many
 * forms parse the file and fill their own fields from it, so this runs before the approved answers are written: the
 * answers then have the last word.
 */
async function attachResume(page: Page | Frame, resumePath: string, resumeName: string) {
  const files = page.locator("input[type=file]");
  const count = await files.count();
  if (!count) return false;
  for (let index = 0; index < count; index += 1) {
    const input = files.nth(index);
    const role = await fileRole(input);
    // Only resume fields get the resume. Ashby's autofill box and its required resume field are both resume fields. A file field that is
    // named for something else (a transcript, a certificate) is left empty, so the form reports it as a gap for the applicant. An unlabelled
    // file input takes the resume only when it is the form's only file field.
    if (role === "resume" || (role === "" && count === 1)) await input.setInputFiles(resumePath).catch(() => undefined);
  }
  const started = Date.now();
  await page.waitForTimeout(800);
  while (Date.now() - started < 25_000) {
    const text = await page.evaluate("document.body.innerText").catch(() => "") as string;
    const held = await page.evaluate(`[].slice.call(document.querySelectorAll('input[type=file]')).some(function(i){return i.files&&i.files.length;})`).catch(() => false);
    if (!UPLOAD_BUSY.test(text) && (text.includes(resumeName) || held || Date.now() - started > 6000)) break;
    await page.waitForTimeout(500);
  }
  // A required resume field can be emptied by the form once its own upload finishes; give each such field the file again.
  const after = page.locator("input[type=file]");
  for (let index = 0; index < (await after.count()); index += 1) {
    const input = after.nth(index);
    if ((await fileRole(input)) !== "resume") continue;
    const empty = await input.evaluate((node) => !(node as HTMLInputElement).files || (node as HTMLInputElement).files!.length === 0).catch(() => false);
    if (empty) {
      await input.setInputFiles(resumePath).catch(() => undefined);
      await page.waitForTimeout(1200);
    }
  }
  return true;
}

/** The file field's own label, or the nearest heading above it, says what it is for: "cover", "resume", "other" (a named document that is not a resume) or "" when no words say. */
async function fileRole(input: Locator): Promise<string> {
  return (await input.evaluate((node) => {
    const classify = (text: string) => {
      const line = text.replace(/\s+/g, " ").trim();
      if (!line) return "";
      // "Resume and cover letter" is a resume field and "Cover letter and resume" is a cover letter field: the word that comes first decides.
      const cover = /\bcover letter\b/i.exec(line);
      const resume = /\b(resume|résumé|cv|curriculum vitae)\b/i.exec(line);
      if (cover && resume) return resume.index < cover.index ? "resume" : "cover";
      if (cover) return "cover";
      if (resume) return "resume";
      if (/\b(transcripts?|certificates?|diplomas?|degrees?|portfolio|references?|passports?|visas?|photos?|photographs?|identity|licen[cs]e|right to work|writing samples?|work samples?|videos?)\b/i.test(line)) return "other";
      return "";
    };
    const labelled = node.id ? document.querySelector('label[for="' + node.id + '"]') : null;
    const named = [labelled ? (labelled as HTMLElement).innerText : "", node.closest("label") ? (node.closest("label") as HTMLElement).innerText : "", node.getAttribute("aria-label") || ""];
    for (const text of named) {
      const role = classify(text);
      if (role) return role;
    }
    let current: Element | null = node;
    for (let depth = 0; depth < 5 && current; depth += 1) {
      const role = classify(((current as HTMLElement).innerText || "").trim().split("\n")[0] || "");
      if (role) return role;
      current = current.parentElement;
    }
    return "";
  }).catch(() => "")) as string;
}

type YesNoGroup = { question: string; required: boolean; pressed: boolean; /** The one option chosen ("yes" or "no"), "both" when more than one is still pressed, or "" when none is. */ picked: string };

/** Ashby draws Yes/No questions as two buttons (data-option), not radios. Each group reports its question and which option is selected. */
async function yesNoGroups(page: Page | Frame): Promise<YesNoGroup[]> {
  return (await page.evaluate(() => {
    // Selected: aria-pressed says so, or the option has the filled background the autofill script leaves without aria-pressed.
    const selected = (option: Element) => {
      const background = getComputedStyle(option).backgroundColor;
      return option.getAttribute("aria-pressed") === "true" || (background !== "rgba(0, 0, 0, 0)" && background !== "transparent");
    };
    const out: Array<{ question: string; required: boolean; pressed: boolean; picked: string }> = [];
    const seen: Element[] = [];
    document.querySelectorAll("button[data-option]").forEach((button) => {
      const group = button.parentElement;
      if (!group || seen.indexOf(group) >= 0) return;
      seen.push(group);
      let question: Element | null = group.previousElementSibling;
      for (let hop = 0; hop < 4 && question && !/\?/.test(question.textContent || ""); hop += 1) question = question.previousElementSibling;
      const text = question ? question.textContent || "" : "";
      if (!text) return;
      const chosen = Array.prototype.filter.call(group.querySelectorAll("button[data-option]"), selected).map((option: Element) => (option.getAttribute("data-option") || "").toLowerCase());
      const picked = chosen.length === 1 ? chosen[0] : chosen.length > 1 ? "both" : "";
      out.push({ question: text.replace(/\*/g, "").replace(/\s+/g, " ").trim(), required: /\*/.test(text), pressed: chosen.length > 0, picked });
    });
    return out;
  })) as YesNoGroup[];
}

/** Picks the Yes or No button of the question whose text matches the label. A real mouse click, so the form's own state updates. Returns whether it is now chosen. */
async function clickYesNo(page: Page | Frame, label: string, value: string) {
  const option = value.trim().toLowerCase();
  if (option !== "yes" && option !== "no") return false;
  const key = label.replace(/\*/g, "").replace(/\s+/g, " ").trim().slice(0, 50).toLowerCase();
  const handle = await page.evaluateHandle(
    ({ key, option }) => {
      const hit: { element: HTMLElement | null } = { element: null };
      const seen: Element[] = [];
      document.querySelectorAll("button[data-option]").forEach((button) => {
        const group = button.parentElement;
        if (!group || hit.element || seen.indexOf(group) >= 0) return;
        seen.push(group);
        let question: Element | null = group.previousElementSibling;
        for (let hop = 0; hop < 4 && question && !/\?/.test(question.textContent || ""); hop += 1) question = question.previousElementSibling;
        const text = (question ? question.textContent || "" : "").replace(/\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
        if (!text || text.indexOf(key) < 0) return;
        hit.element = group.querySelector('button[data-option="' + option + '"]') as HTMLElement | null;
      });
      return hit.element;
    },
    { key, option },
  );
  const element = handle.asElement() as ElementHandle<HTMLElement> | null;
  if (!element) return false;
  const chosen = () =>
    element.evaluate((node) => {
      const background = getComputedStyle(node).backgroundColor;
      return node.getAttribute("aria-pressed") === "true" || (background !== "rgba(0, 0, 0, 0)" && background !== "transparent");
    });
  if (!(await chosen())) await element.click({ timeout: 5_000 }).catch(() => undefined);
  return chosen();
}

/**
 * Picks the radio of one question whose own label reads exactly as the answer, with a real click. The question is found by the field's name or by
 * its heading: two questions often offer the same choices ("Beginner, Advanced"), so a choice is never looked for on the whole page.
 */
async function clickRadioOption(page: Page | Frame, field: { label: string; fieldName: string; value: string }) {
  if (!field.value.trim()) return false;
  const handle = await page.evaluateHandle(({ label, name, value }) => {
    const plain = (text: string | null | undefined) => (text || "").replace(/[✱*]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const inputs = Array.prototype.slice.call(document.querySelectorAll("input[type=radio]")) as HTMLInputElement[];
    const heading = (input: HTMLInputElement) => {
      const set = input.closest("fieldset,[role=radiogroup]");
      const by = set && set.getAttribute("aria-labelledby");
      const legend = set && (set.querySelector("legend") || (by ? document.getElementById(by) : null));
      if (legend) return plain(legend.textContent);
      if (set && set.getAttribute("aria-label")) return plain(set.getAttribute("aria-label"));
      const box = input.closest("ul,ol,div");
      return plain(box && box.previousElementSibling ? box.previousElementSibling.textContent : "");
    };
    let group = inputs.filter((input) => Boolean(name) && input.name === name);
    if (!group.length) {
      const names: string[] = [];
      inputs.forEach((input) => { if (heading(input) === plain(label) && names.indexOf(input.name) < 0) names.push(input.name); });
      if (names.length !== 1) return null;
      group = inputs.filter((input) => input.name === names[0]);
    }
    for (const input of group) {
      const own = input.id ? document.querySelector('label[for="' + input.id.replace(/"/g, "") + '"]') : null;
      const box = own || input.closest("label, li, div");
      if (box && plain(box.textContent) === plain(value)) return input;
    }
    return null;
  }, { label: field.label, name: field.fieldName, value: field.value });
  const element = handle.asElement() as ElementHandle<HTMLInputElement> | null;
  if (!element) return false;
  if (!(await element.isChecked().catch(() => false))) await element.check({ timeout: 5_000 }).catch(() => undefined);
  return element.isChecked().catch(() => false);
}

/** Statements about the applicant that the employer's page had already answered for them. */
const speaksForApplicant = (label: string) => isPersonalDeclarationQuestion(label) || /\bi (?:confirm|declare|certify|agree|acknowledge|consent|have|am|do)\b/i.test(label) || isSensitiveCategory(classifyQuestion(label));

/** The applicant's answer for a field, from the approved pack. Matched by the field's name or by its label. */
const packAnswer = (pack: AutofillPack, name: string, label: string) => pack.fields.find((field) => field.value && ((name && field.fieldName === name) || same(field.label, label)));

/** Which option of a radio group is chosen now, by its visible text. Empty when none is. */
async function pickedChoice(form: Page | Frame, name: string): Promise<string> {
  if (!name) return "";
  const chosen = await form.locator("input[type=radio]:checked").evaluateAll((nodes, wanted) => nodes
    .filter((node) => (node as HTMLInputElement).name === wanted)
    .map((node) => {
      const input = node as HTMLInputElement;
      return (input.labels && input.labels[0] ? input.labels[0].textContent : input.closest("label")?.textContent || input.getAttribute("aria-label") || "").replace(/[✱*]/g, "").replace(/\s+/g, " ").trim();
    }), name).catch(() => [] as string[]);
  return chosen[0] || "";
}

/** A choice the page had already picked before the agent touched it. */
type Preset = { name: string; question: string; picked: string };
type Presets = { chosen: Array<OpenField & { name: string }>; presets: Preset[] };

/**
 * Clears what the page had ticked in advance: offers of marketing, and statements only the applicant can make. A tick the applicant declined is
 * unticked. The statements are marked, so they are then answered like any other question. A radio cannot be cleared, so each choice made in advance
 * is reported: one the applicant answers is replaced later, and one nobody answered is reported for the applicant to look at.
 */
async function clearPresets(form: Page | Frame, pack: AutofillPack): Promise<Presets> {
  const boxes = form.locator("input[type=checkbox]:checked, input[type=radio]:checked");
  const chosen: Array<OpenField & { name: string }> = [];
  const presets: Preset[] = [];
  for (const box of await boxes.elementHandles().catch(() => [])) {
    const info = await box.evaluate((node) => {
      const input = node as HTMLInputElement;
      const own = input.labels && input.labels[0] ? input.labels[0].textContent : input.getAttribute("aria-label");
      const set = input.closest("fieldset,[role=radiogroup]");
      const legend = set ? set.querySelector("legend") : null;
      const options = input.type === "radio" && input.name
        ? Array.from((input.getRootNode() as Document | ShadowRoot).querySelectorAll("input[type=radio]"))
          .filter((other) => (other as HTMLInputElement).name === input.name)
          .map((other) => {
            const radio = other as HTMLInputElement;
            return ((radio.labels && radio.labels[0] ? radio.labels[0].textContent : radio.closest("label")?.textContent) || radio.getAttribute("aria-label") || "").replace(/[✱*]/g, "").replace(/\s+/g, " ").trim();
          })
          .filter(Boolean)
        : [];
      return { type: input.type, name: input.name, label: (own || "").replace(/\s+/g, " ").trim(), question: ((legend && legend.textContent) || "").replace(/[✱*]/g, "").replace(/\s+/g, " ").trim(), options };
    }).catch(() => null);
    if (!info) continue;
    if (info.type === "radio") {
      presets.push({ name: info.name, question: info.question, picked: info.label });
      if (info.question && speaksForApplicant(info.question) && !packAnswer(pack, info.name, info.question)) chosen.push({ name: info.name, label: info.question, type: "select", options: info.options });
      continue;
    }
    const answer = packAnswer(pack, info.name, info.label);
    if (answer) {
      // The applicant's own "no" to a box the page ticked is kept: the box is unticked.
      if (/^(no|false|n)$/i.test(answer.value.trim())) await box.uncheck({ timeout: 3_000 }).catch(() => undefined);
      continue;
    }
    const offer = isOptionalContact(info.label);
    if (!offer && !speaksForApplicant(info.label)) continue;
    await box.uncheck({ timeout: 3_000 }).catch(() => undefined);
    if (!offer) await box.evaluate((node) => (node as HTMLElement).setAttribute("data-cva-preset", "1")).catch(() => undefined);
  }
  return { chosen, presets };
}

/** Enters one answer the way a person would: a text box, a drop-down, a radio group, a Yes/No button. Returns whether it is now set. */
async function enterAnswer(form: Page | Frame, answer: { label: string; value: string }) {
  if (await fillField(form, answer.label, answer.value).catch(() => false)) return true;
  if (await clickRadioOption(form, { label: answer.label, fieldName: "", value: answer.value }).catch(() => false)) return true;
  return clickYesNo(form, answer.label, answer.value).catch(() => false);
}

/** Attaches the generated cover letter, as a PDF, to a file field labelled for a cover letter. Forms that take a letter as text are left to the answers. */
async function attachCoverLetter(page: Page | Frame, letterPath: () => Promise<string>, letter: string) {
  if (!letter.trim()) return false;
  const files = page.locator("input[type=file]");
  const count = await files.count();
  let target = -1;
  for (let index = 0; index < count && target < 0; index += 1) {
    if ((await fileRole(files.nth(index))) === "cover") target = index;
  }
  if (target < 0) return false;
  await files.nth(target).setInputFiles(await letterPath()).catch(() => undefined);
  await page.waitForTimeout(1200);
  return true;
}


/** Prints pages to PDF in a separate hidden browser, because a visible one cannot. */
async function printPdf(html: string, file: string) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({ headless: true, executablePath: process.env.AUTO_APPLY_BROWSER_PATH || undefined }).catch((error: unknown) => (process.env.AUTO_APPLY_BROWSER_PATH ? Promise.reject(error) : chromium.launch({ headless: true, channel: "chrome" })));
  try {
    const page = await browser.newPage();
    // The page is our own HTML. It has nothing to fetch from a private address.
    await guardBrowserContext(page.context(), {});
    await page.setContent(html);
    await page.pdf({ path: file, format: "A4", printBackground: true });
  } finally {
    await browser.close().catch(() => undefined);
  }
}

const letterHtml = (letter: string) => `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.45;margin:48px;color:#111}</style></head><body><div style="white-space:pre-wrap">${esc(letter)}</div></body></html>`;

const SUBMIT_NAME = /^\s*(submit( your| my)? application|submit|apply( now)?|send( my)? application|complete application|submit and apply)\s*$/i;
const NEXT_NAME = /^\s*(next( step| page)?|continue|save (?:and|&) continue|save (?:and|&) next|review( (?:my|your))?( application)?|go to next step)\s*[›→>]?\s*$/i;
/** Job boards whose terms rule out automated applications. */
const HAND_OVER_HOSTS = /(^|\.)(linkedin|seek|indeed)\.(com|co|net)(\.[a-z]{2})?$/i;
const HAND_OVER_REASON = "This job board does not allow automated applications, so the agent does not open it. Everything is prepared for you to apply there yourself.";
/** Whether an address is on a job board the agent never sends an application to. */
export const handsOver = (href: string) => { try { return HAND_OVER_HOSTS.test(new URL(href).hostname); } catch { return false; } };
/** The most pages one application is followed through. */
export const MAX_PAGES = 25;

/**
 * The last visible, enabled button whose whole name matches. Covered and hidden buttons do not count, and neither do those of a small form that is
 * not the application: a newsletter box in the footer, a search box or a job alert.
 */
async function findButton(form: Page | Frame, name: RegExp) {
  const buttons = form.getByRole("button", { name });
  for (let index = (await buttons.count()) - 1; index >= 0; index -= 1) {
    const button = buttons.nth(index);
    if (!(await button.isVisible().catch(() => false)) || !(await button.isEnabled().catch(() => false))) continue;
    const other = await button.evaluate((node) => {
      if (node.closest("footer,nav,[role=contentinfo],[role=search],[role=navigation]")) return true;
      const own = node.closest("form");
      if (!own) return false;
      const count = (root: ParentNode) => Array.prototype.filter.call(root.querySelectorAll("input:not([type=hidden]),textarea,select"), (field: HTMLElement) => field.offsetWidth || field.offsetHeight).length;
      return count(own) <= 1 && (count(document) > count(own) + 1 || /newsletter|subscri|job alert|search/i.test(own.textContent || ""));
    }).catch(() => false);
    if (!other) return button;
  }
  return null;
}

const CONTINUE_OR_SUBMIT = [NEXT_NAME, SUBMIT_NAME];
const canGoOn = async (form: Page | Frame) => { for (const name of CONTINUE_OR_SUBMIT) if (await findButton(form, name)) return true; return false; };

/** "jobs.lever.co" and "api.lever.co" are one site; "acme.com.au" keeps three parts. */
const siteOf = (href: string) => { try { const parts = new URL(href).hostname.split("."); return parts.slice(/^(?:com?|net|org|gov|edu)$/.test(parts.at(-2) || "") ? -3 : -2).join("."); } catch { return ""; } };
const carries = (request: Request, email: string) => Boolean(email) && [email, encodeURIComponent(email)].some((form) => request.url().includes(form) || (request.postData() || "").includes(form));
const isWrite = (request: Request) => !/^(?:GET|HEAD|OPTIONS)$/.test(request.method());

/** Notes what leaves the page after a press, which is the only evidence of whether the employer may have the application. */
function watchSends(page: Page, form: Page | Frame, email: string) {
  const sites = new Set([siteOf(page.url()), siteOf(form.url())]);
  const sent = new Map<Request, number>();
  let writes = 0;
  const onRequest = (request: Request) => {
    if (isWrite(request)) writes += 1;
    if ((isWrite(request) && (sites.has(siteOf(request.url())) || request.isNavigationRequest() || isSubmitRequest(request.method(), request.url(), request.postData()))) || carries(request, email)) sent.set(request, 0);
  };
  const onResponse = (response: Response) => { if (sent.has(response.request())) sent.set(response.request(), response.status()); };
  page.on("request", onRequest);
  page.on("response", onResponse);
  return {
    /** Something went out that the employer's server did not refuse. */
    maybeSent: () => [...sent.values()].some((status) => status < 400 || status >= 500),
    waiting: () => [...sent.values()].some((status) => status === 0),
    nothingLeft: () => writes === 0 && sent.size === 0,
    stop: () => { page.off("request", onRequest); page.off("response", onResponse); },
  };
}

/** Changes when the form moves to another page or step, and stays the same while it only redraws. */
const formSignature = async (page: Page, form: Page | Frame) =>
  `${page.url().split("#")[0]}|${await form.evaluate(`(function(){${DEEP}return deep('input:not([type=hidden]),textarea,select').filter(function(e){return e.offsetWidth||e.offsetHeight;}).map(function(e){return e.id||e.name||e.getAttribute('aria-label')||e.type;}).join(',')+'|'+[].slice.call(document.querySelectorAll('h1,h2,h3,legend')).filter(function(e){return e.offsetHeight;}).map(function(e){return e.textContent.trim();}).join(',').slice(0,600);})()`).catch(() => "")}`;

async function settle(page: Page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 15_000 }).catch(() => undefined);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(700);
}

type Guard = { release: () => Promise<void>; pressing: (on: boolean) => void; stopped: () => number };

/**
 * Keeps a check run from sending anything. While "Continue" is being pressed nothing but reading may leave the page, because on many sites that button
 * already sends the details. `release` takes the guard off, so the applicant can press Submit in the same tab.
 */
async function guardSubmit(page: Page, email: string): Promise<Guard> {
  let pressing = false;
  let pressed = false;
  let stopped = 0;
  const handler = (route: Route) => {
    const request = route.request();
    if (!isSubmitRequest(request.method(), request.url(), request.postData()) && !(pressing && isWrite(request)) && !(pressed && carries(request, email))) return route.fallback();
    if (pressing) stopped += 1;
    return route.abort();
  };
  await page.route("**/*", handler);
  const session = await page.context().newCDPSession(page);
  await session.send("Page.enable");
  const { identifier } = (await session.send("Page.addScriptToEvaluateOnNewDocument", { source: SUBMIT_GUARD_INIT_SCRIPT })) as { identifier: string };
  await page.evaluate(SUBMIT_GUARD_INIT_SCRIPT).catch(() => undefined);
  return {
    pressing: (on) => { pressing = on; if (on) { pressed = true; stopped = 0; } },
    stopped: () => stopped,
    release: async () => {
      await page.unroute("**/*", handler).catch(() => undefined);
      await session.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }).catch(() => undefined);
      for (const frame of page.frames()) await frame.evaluate("window.__cvaSubmitAllowed=true").catch(() => undefined);
    },
  };
}

export type ApplyAgentArgs = {
  pack: AutofillPack;
  profile: Partial<Profile>;
  mode: AgentMode;
  /** The approved resume. Without it a plain one is printed from the profile. */
  resumePdf?: Uint8Array | null;
  /** The approved resume as a page to print, when there is no finished PDF. */
  resumeHtml?: string;
  /** Where to keep the screenshot and the files to upload. */
  workDir?: string;
  headless?: boolean;
  /** Tests point the agent at a form on this machine. */
  allowLocalUrls?: boolean;
  /** How long to wait for the employer's confirmation after Submit. */
  confirmTimeoutMs?: number;
  signal?: AbortSignal;
  /** Asked before every press that could send the application, so a stop or an edit made meanwhile counts. The button is pressed only when it says yes. Required for a submit run. */
  beforeSubmit?: () => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** A last look at what the button does. A reason stops the press and leaves the page to the applicant. */
  checkFinalPage?: (page: { title: string; button: string; labels: string[] }) => Promise<string | null>;
  /** The applicant's own browser. Without it a temporary one is opened and closed. */
  context?: BrowserContext;
  /** A tab the applicant has just dealt with: carry on from it. `filled` says the agent had already filled the page it shows. */
  resume?: { page: Page; filled: boolean; /** The uncertain attempt whose Continue this tab is past. */ attemptId?: string };
  /** Given a tab that is left open for the applicant. Only used with `context`. */
  onHold?: (page: Page) => void;
  /** Called after each step, with what was done and never what was typed. */
  onStep?: (step: string) => Promise<void> | void;
  /** Works out answers for required fields the approved answers do not cover. Anything it leaves out goes to the applicant. */
  answerOpen?: (fields: OpenField[]) => Promise<Array<{ label: string; value: string; source?: string }>>;
  /** The applicant's own saved answers for choices the page had already picked. Nothing a model wrote. */
  answerPicked?: (fields: OpenField[]) => Promise<Array<{ label: string; value: string; source?: string }>>;
  /** Called for every answer that was actually entered into the form, so the applicant can see what was sent. */
  onAnswered?: (answer: { label: string; value: string; source?: string }) => void;
};

/**
 * Runs the agent. Once a Continue press may have reached the employer, the outcome is "uncertain" whatever stops the run later, and the
 * applicant is told it may have been received. The only exception is a form that refused the answers, which is reported as failed.
 */
export async function runApplyAgent(args: ApplyAgentArgs): Promise<AgentResult> {
  // A tab carried on from a Continue that may have sent the application has already been sent once, so nothing it reaches may be released.
  const mayHaveSent = { value: Boolean(args.resume?.attemptId) };
  const result = await applyAgentPages(args, mayHaveSent);
  if (!mayHaveSent.value || result.status === "submitted" || result.status === "failed") return result;
  if (result.status === "uncertain") return { ...result, pressed: true };
  return {
    ...result,
    status: "uncertain",
    pressed: true,
    reason: `Continue may have sent this application, so the employer may have received it. Check your email or the employer's site before trying again. ${result.reason}`.trim(),
  };
}

async function applyAgentPages(args: ApplyAgentArgs, mayHaveSent: { value: boolean }): Promise<AgentResult> {
  const applyUrl = safeHttpUrl(args.pack.job.applyUrl);
  const base = { filled: 0, total: 0, missing: [] as string[], url: applyUrl || args.pack.job.applyUrl, pressed: false };
  if (!applyUrl) return { ...base, status: "failed", reason: "The application has no usable web address." };
  if (handsOver(applyUrl)) return { ...base, status: "blocked", stop: "refused", reason: HAND_OVER_REASON };
  if (!args.allowLocalUrls && !isPublicHttpUrl(applyUrl)) {
    return { ...base, status: "failed", reason: "The agent only opens public employer sites." };
  }

  const workDir = args.workDir || (await fs.mkdtemp(path.join(os.tmpdir(), "cva-agent-")));
  await fs.mkdir(workDir, { recursive: true });
  let own: Browser | null = null;
  let context = args.context;
  if (!context) {
    const { chromium } = await import("playwright");
    const headless = args.headless ?? process.env.AUTO_APPLY_BROWSER_HEADLESS !== "false";
    // AUTO_APPLY_BROWSER_PATH points at a Chromium or Chrome binary; without it the bundled one is tried, then the installed Chrome.
    const browser = await chromium
      .launch({ headless, executablePath: process.env.AUTO_APPLY_BROWSER_PATH || undefined })
      .catch((error: unknown) => (process.env.AUTO_APPLY_BROWSER_PATH ? Promise.reject(error) : chromium.launch({ headless, channel: "chrome" })));
    own = browser;
    context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await guardBrowserContext(context, { allowLocalUrls: args.allowLocalUrls });
  }
  const browserContext = context;
  let page = args.resume?.page ?? (await browserContext.newPage());
  let guarding: Guard | null = null;
  const email = (args.pack.fields.find((field) => /@/.test(field.value) && /e-?mail/i.test(`${field.type} ${field.label}`))?.value || args.profile.email || "").trim();
  let held = false;
  const stop = () => void (own ? own.close() : page.close()).catch(() => undefined);
  args.signal?.addEventListener("abort", stop, { once: true });
  // Employer pages must never steer the browser to private or loopback hosts, including through redirects and sub-requests.
  const privateHosts = (route: Route) => (isPublicHttpUrl(route.request().url()) ? route.fallback() : route.abort("blockedbyclient"));
  const guard = async (target: Page) => {
    if (!args.allowLocalUrls) await target.route(/^https?:/i, privateHosts);
    if (args.mode === "check") guarding = await guardSubmit(target, email);
  };
  const step = async (text: string) => { await args.onStep?.(text); };
  const shot = async (name: string) => {
    const file = path.join(workDir, name);
    await page.screenshot({ path: file, fullPage: true }).catch(() => undefined);
    return file;
  };
  /** Leaves the tab with the applicant when there is a browser to leave it in. */
  const hold = async <T extends AgentResult>(result: T): Promise<T> => {
    if (!args.context || !args.onHold || result.stop === "refused" || page.isClosed()) return result;
    await guarding?.release();
    held = true;
    args.onHold(page);
    return { ...result, held: true };
  };

  try {
    if (!args.resume) {
      await guard(page);
      await page.goto(applyUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await settle(page);
      await step("Opened the employer's page");
    } else {
      if (args.mode === "check") guarding = await guardSubmit(page, email);
      // Signing in often lands on the site's home page, so the application is opened again.
      if (!args.resume.filled && !(await visibleFieldCount(await findForm(page)))) {
        await page.goto(applyUrl, { waitUntil: "domcontentloaded", timeout: 45_000 });
        await settle(page);
      }
    }

    let form = await findForm(page);
    let state = await pageState(page, form);
    // The job board check is repeated wherever the application can move: after the first address, each Apply click or popup, each page change and
    // before every Continue or Submit. It looks at the tab's address, the form's frame and where the button's form would send the application.
    const boardRefusal = (): AgentResult => ({ ...base, status: "blocked", stop: "refused", reason: HAND_OVER_REASON, url: page.url() });
    const onJobBoard = async (button?: Locator) => {
      const addresses = [page.url(), form.url()];
      if (button) addresses.push(await button.evaluate((node) => (node as HTMLButtonElement).form?.action || "").catch(() => ""));
      return addresses.some((address) => handsOver(address));
    };
    if (await onJobBoard()) return boardRefusal();
    const wall = async (blockers: string[], extra: Partial<AgentResult> = {}) => {
      const refused = blockers.includes("automation_blocked") || blockers.includes("paywall");
      return hold({ ...base, ...extra, status: "blocked" as const, stop: refused ? ("refused" as const) : ("wall" as const), reason: blockerMessage(blockers), url: state.url, screenshot: await shot("blocked.png") });
    };
    const before = pageBlockers(state.text, state.url, state.challenge);
    if (before.length) return await wall(before);

    // Many job pages show the description first and open the form behind an Apply button (Airbnb, Stripe). Opening it is
    // navigation, not a submission, so the agent follows it when the page shows too few fields to be the form.
    if ((await visibleFieldCount(form)) < 3) {
      const applyControls = page.locator("a, button").filter({ hasText: /^\s*apply( now| for (?:this|the) (?:role|job|position))?\s*$/i });
      const count = await applyControls.count();
      for (let index = 0; index < count; index += 1) {
        const control = applyControls.nth(index);
        if (!(await control.isVisible().catch(() => false))) continue;
        const popup = page.waitForEvent("popup", { timeout: 4_000 }).catch(() => null);
        await control.click({ timeout: 5_000 }).catch(() => undefined);
        const next = await popup;
        if (next) {
          await page.close().catch(() => undefined);
          page = next;
          await guard(page);
          // A new tab starts blank, so it is waited for until it has an address.
          await next.waitForURL(/^https?:/i, { timeout: 5_000 }).catch(() => undefined);
        }
        await settle(page);
        break;
      }
      form = await findForm(page);
      if (await onJobBoard()) return boardRefusal();
      state = await pageState(page, form);
      const after = pageBlockers(state.text, state.url, state.challenge);
      if (after.length) return await wall(after);
    }

    const personName = (args.profile.name || "Resume").normalize("NFC").replace(/[^\p{L}\p{M}\p{N} .'-]+/gu, "").trim() || "Resume";
    const resumeName = `${personName} - Resume.pdf`;
    const resumePath = path.join(workDir, resumeName);
    const letterPath = path.join(workDir, `${personName} - Cover Letter.pdf`);
    if (args.resumePdf) await fs.writeFile(resumePath, args.resumePdf);
    let printed = Boolean(args.resumePdf);
    const total = { filled: 0, total: 0 };
    let uploaded = Boolean(args.resume?.filled);
    let skipFill = Boolean(args.resume?.filled);
    const permit = async () => {
      const answer = args.beforeSubmit ? await args.beforeSubmit() : { ok: false as const, reason: "This run may not submit." };
      return answer.ok ? null : answer.reason;
    };

    for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber += 1) {
      const stillOpen: string[] = [];
      // Choices the page had picked in advance that the applicant's answers did not settle: the agent stops on these.
      const unresolved: string[] = [];
      if (!skipFill) {
        const presets = await clearPresets(form, args.pack);
        if (!uploaded && (await form.locator("input[type=file]").count())) {
          if (!printed) { await printPdf(args.resumeHtml || buildResumeHtml(args.profile), resumePath); printed = true; }
          uploaded = await attachResume(form, resumePath, resumeName);
        }
        await attachCoverLetter(form, async () => { await printPdf(letterHtml(args.pack.coverLetter), letterPath); return letterPath; }, args.pack.coverLetter);
        const report = await fillKnownFields(form, args, pageNumber);
        total.total += report.total;
        total.filled = Math.min(total.total, total.filled + report.filled);
        stillOpen.push(...report.stillOpen);
        // A choice the page had picked is replaced with the applicant's saved answer, then read back. One that does not take stops the agent.
        const saved = presets.chosen.length && args.answerPicked ? await args.answerPicked(presets.chosen.map((field) => ({ label: field.label, type: field.type, options: field.options }))).catch(() => []) : [];
        for (const field of presets.chosen) {
          const answer = saved.find((entry) => same(entry.label, field.label) && field.options.some((option) => same(option, entry.value)));
          const took = answer && (await clickRadioOption(form, { label: field.label, fieldName: field.name, value: answer.value }).catch(() => false)) && same(await pickedChoice(form, field.name), answer.value);
          if (answer && took) {
            args.onAnswered?.({ label: field.label, value: answer.value, source: answer.source });
            total.filled += 1;
            total.total += 1;
          } else unresolved.push(field.label);
        }
        // A choice the page had picked that the applicant has an approved answer for must now show that answer.
        for (const preset of presets.presets) {
          const answer = packAnswer(args.pack, preset.name, preset.question);
          if (answer && !same(await pickedChoice(form, preset.name), answer.value)) unresolved.push(preset.question || preset.picked);
        }
        await step(`Filled page ${pageNumber}`);
      }
      skipFill = false;

      let missing = await openFields(form, resumeName);
      if (missing.length && args.answerOpen) {
        const answers = await args.answerOpen(missing).catch(() => []);
        let added = 0;
        for (const answer of answers) {
          if (!(await enterAnswer(form, answer))) continue;
          added += 1;
          args.onAnswered?.(answer);
        }
        if (added) {
          total.filled += added;
          total.total += added;
          await step(`Answered ${added} more ${added === 1 ? "question" : "questions"} on page ${pageNumber}`);
          missing = await openFields(form, resumeName);
        }
      }
      state = await pageState(page, form);
      const labels = missing.map((field) => field.label);
      const result = { ...base, ...total, missing: labels, url: state.url };
      const afterFill = pageBlockers(state.text, state.url, state.challenge);
      if (afterFill.length) return await wall(afterFill, result);
      const gap = async (reason: string) => hold({ ...result, status: "blocked" as const, stop: "gap" as const, reason, screenshot: await shot("incomplete.png") });
      if (labels.length) return await gap(`Required ${labels.length === 1 ? "field" : "fields"} the approved answers do not cover: ${labels.slice(0, 4).join("; ")}.`);
      if (stillOpen.length) return await gap(`${stillOpen.length === 1 ? "A field" : `${stillOpen.length} fields`} the agent could not fill from your answers: ${stillOpen.slice(0, 4).join("; ")}. Open the form and pick ${stillOpen.length === 1 ? "it" : "them"} yourself.`);

      if (unresolved.length) return await gap(`The page had already picked an answer for: ${unresolved.slice(0, 3).join("; ")}. Check it and send the form yourself.`);

      const next = await findButton(form, NEXT_NAME);
      const button = next ? null : await findButton(form, SUBMIT_NAME);
      if (next) {
        // Nothing is pressed on a job board, so the address is checked again before this Continue.
        if (await onJobBoard(next)) return boardRefusal();
        // "Continue" can turn out to be the last step, so in a submit run the posting is claimed before the first one.
        if (args.mode === "submit") {
          const refusal = await permit();
          if (refusal) return { ...result, status: "blocked", reason: refusal };
        }
        const was = await formSignature(page, form);
        const earlier = state;
        const sends = watchSends(page, form, email);
        const guard = guarding as Guard | null;
        guard?.pressing(true);
        await next.click({ timeout: 8_000 }).catch(() => undefined);
        let moved = false;
        for (const deadline = Date.now() + 15_000; Date.now() < deadline && !moved; ) {
          await page.waitForTimeout(500);
          form = await findForm(page);
          moved = (await formSignature(page, form)) !== was;
        }
        await settle(page);
        guard?.pressing(false);
        sends.stop();
        form = await findForm(page);
        // The press may have carried the applicant to a job board. Nothing more is pressed there, and anything that may have left counts as sent.
        if (await onJobBoard()) {
          if (args.mode === "submit" && sends.maybeSent()) mayHaveSent.value = true;
          return { ...boardRefusal(), pressed: true };
        }
        state = await pageState(page, form);
        const goesOn = await canGoOn(form);
        const sent = args.mode === "submit" && !goesOn ? confirmationIn(state.text, earlier.text) : "";
        if (sent) return { ...result, pressed: true, status: "submitted", reason: "The employer's page confirmed the application.", confirmation: sent, url: state.url, screenshot: await shot("submitted.png") };
        const walls = pageBlockers(state.text, state.url, state.challenge);
        const problems = state.errors.filter((line) => FORM_ERROR.test(line) && !earlier.errors.includes(line));
        // Something left the page. It counts as sent unless the employer's form refused it: new errors and nothing still on its way.
        if (args.mode === "submit" && sends.maybeSent() && !(problems.length && !sends.waiting())) mayHaveSent.value = true;
        // Continue sent the details and no further step followed, or nothing changed at all: it may have been the last step. Then it is never tried again by itself.
        const last = args.mode === "submit" && (moved ? !goesOn && (sends.maybeSent() || !(await visibleFieldCount(form))) : sends.maybeSent() && !problems.length);
        if (last) return { ...result, pressed: true, status: "uncertain", reason: `${walls.length ? `${blockerMessage(walls)} ` : ""}Continue may have sent this application, but the page did not confirm it. Check your email or the employer's site before trying again.`, url: state.url, screenshot: await shot("uncertain.png") };
        if (walls.length) return await wall(walls, { ...result, filled: 0 });
        if (args.mode === "check" && guard?.stopped() && !goesOn) moved = false;
        if (!moved) return await gap(problems.length ? `The form will not go on: ${problems.slice(0, 3).join("; ")}.` : args.mode === "check" ? "The next page only opens once this one is sent, so the check stops here. Nothing was submitted." : "The form did not move on after Continue. Check this page.");
        await step(`Went on to page ${pageNumber + 1}`);
        continue;
      }

      const ready = { ...result, screenshot: await shot("filled.png") };
      if (args.mode === "check") return await hold({ ...ready, status: "ready" as const, reason: "The form is filled and complete. Nothing was submitted." });
      if (!button) return await hold({ ...ready, status: "blocked" as const, stop: "gap" as const, reason: "There is no Submit button the agent can press." });
      if (args.checkFinalPage) {
        const labels = await form.locator("label:visible, legend:visible").allInnerTexts().catch(() => [] as string[]);
        const objection = await args.checkFinalPage({ title: await page.title().catch(() => ""), button: await button.innerText().catch(() => ""), labels: labels.map((label) => label.replace(/\s+/g, " ").trim()).filter(Boolean) }).catch(() => null);
        if (objection) return await gap(objection);
      }
      // Nothing is pressed on a job board, and a Submit whose form sends to one is never pressed.
      if (await onJobBoard(button)) return boardRefusal();
      const refusal = await permit();
      if (refusal) return { ...ready, status: "blocked", reason: refusal };
      if (args.signal?.aborted) return { ...ready, status: "blocked", reason: "You stopped the run before anything was sent." };
      await step("Pressing Submit");
      return await submitOnce({ page, form, button, ready, state, shot, email, confirmTimeoutMs: args.confirmTimeoutMs });
    }
    return await hold({ ...base, ...total, status: "blocked" as const, stop: "gap" as const, reason: `This application has more than ${MAX_PAGES} pages. Finish it in the open tab.`, screenshot: await shot("incomplete.png") });
  } finally {
    args.signal?.removeEventListener("abort", stop);
    if (own) await own.close().catch(() => undefined);
    else if (!held) await page.close().catch(() => undefined);
  }
}

/**
 * Presses Submit once, then reads what the employer's page says. Whatever goes wrong from here is "uncertain", never "not sent", with one exception:
 * the form is still there, shows a new error, and nothing is on its way to the employer.
 */
async function submitOnce(args: { page: Page; form: Page | Frame; button: Locator; ready: Omit<AgentResult, "status" | "reason">; state: PageState; shot: (name: string) => Promise<string>; email: string; confirmTimeoutMs?: number }): Promise<AgentResult> {
  const { page, form, shot, state: before } = args;
  const result = { ...args.ready, pressed: true };
  const sends = watchSends(page, form, args.email);
  try {
    await args.button.click();
    const deadline = Date.now() + (args.confirmTimeoutMs ?? 25_000);
    let latest = before;
    let refusals = 0;
    while (Date.now() < deadline) {
      await page.waitForTimeout(700);
      latest = await pageState(page, form).catch(() => latest);
      // A progress label such as "Application complete" is no confirmation while the page still offers Submit or Next.
      const done = confirmationIn(latest.text, before.text);
      if (done && !(await canGoOn(form))) return { ...result, status: "submitted", reason: "The employer's page confirmed the application.", confirmation: done, url: latest.url, screenshot: await shot("submitted.png") };
      const blockers = pageBlockers(latest.text, latest.url, latest.challenge);
      if (blockers.length) return { ...result, status: "uncertain", reason: `${blockerMessage(blockers)} This appeared after Submit was pressed, so check whether the application arrived.`, url: latest.url, screenshot: await shot("blocked-after-submit.png") };
      // A banner that was there before is not a rejection. A field newly marked invalid, or a new line that says what is wrong, is, once the form is
      // still open and no request is waiting for its answer. It is read twice, because a page can show an old error while it is being replaced.
      const problems = latest.errors.filter((line) => FORM_ERROR.test(line) && !before.errors.includes(line));
      const refused = (latest.invalid > before.invalid || problems.length > 0) && !sends.waiting() && Boolean(await findButton(form, SUBMIT_NAME).catch(() => null));
      refusals = refused ? refusals + 1 : 0;
      if (refusals >= 2) {
        return { ...result, status: "failed", reason: `The form rejected the answers${problems.length ? `: ${problems.slice(0, 3).join("; ")}` : ` (${latest.invalid} field${latest.invalid === 1 ? "" : "s"} marked invalid)`}. Nothing was retried.`, url: latest.url, screenshot: await shot("rejected.png") };
      }
    }
    if (sends.nothingLeft() && (await findButton(form, SUBMIT_NAME).catch(() => null))) {
      return { ...result, status: "failed", reason: "The form did not accept Submit, and nothing was sent. Open it to see what it asks for.", url: latest.url, screenshot: await shot("rejected.png") };
    }
    return { ...result, status: "uncertain", reason: "Submit was pressed but the page never confirmed it. Check your email or the employer's site before trying again.", url: latest.url, screenshot: await shot("uncertain.png") };
  } catch (error) {
    return { ...result, status: "uncertain", reason: `Submit was pressed and then the agent lost the page (${error instanceof Error ? error.message.split("\n")[0] : "unknown error"}). Check your email or the employer's site before trying again.` };
  } finally {
    sends.stop();
  }
}

async function openFields(form: Page | Frame, resumeName: string): Promise<OpenField[]> {
  const missing = await missingRequired(form, resumeName);
  // Ashby keeps the required mark in CSS, so any Yes/No question left unselected counts as missing.
  for (const group of await yesNoGroups(form).catch(() => [])) if (!group.pressed) missing.push({ label: group.question.slice(0, 160), type: "select", options: ["Yes", "No"] });
  return missing;
}

/** Writes the approved answers into the page, then fixes the controls the in-page script cannot set. Later pages only report what they show. */
async function fillKnownFields(form: Page | Frame, args: ApplyAgentArgs, pageNumber: number) {
  const report = (await form.evaluate(`(${AUTOFILL_FUNCTION})(${JSON.stringify({ ...args.pack, kind: "cva-autofill", version: 1 })})`)) as { filled: number; total: number; results: Array<{ label: string; status: string }> };
  // Its results panel repeats every question, which must not be mistaken for the employer's own text.
  await form.evaluate("(document.getElementById('cva-autofill-panel')||{remove(){}}).remove()").catch(() => undefined);
  // The in-page script can report a Yes/No question as filled without choosing an option, so every Yes/No answer is set here.
  for (const field of args.pack.fields) {
    if (field.type !== "file" && /^(yes|no)$/i.test(field.value.trim())) await clickYesNo(form, field.label, field.value).catch(() => false);
    if (field.type === "select" && field.value) await clickRadioOption(form, field).catch(() => false);
  }
  // An answered field the page still shows empty is a gap, required or not: the agent must not call the form ready without it.
  const stillOpen: string[] = [];
  // Read back as a radio is: a Yes/No question on this page must now show the applicant's answer alone. A choice the page had picked that is still
  // there, or one that did not take, is a gap, whatever a click reported.
  const groups = await yesNoGroups(form).catch(() => [] as YesNoGroup[]);
  const askedIn = (question: string, label: string) => { const key = label.replace(/\*/g, "").replace(/\s+/g, " ").trim().slice(0, 50).toLowerCase(); return key.length > 0 && question.toLowerCase().includes(key); };
  for (const field of args.pack.fields) {
    if (field.type === "file" || !/^(yes|no)$/i.test(field.value.trim())) continue;
    const group = groups.find((entry) => askedIn(entry.question, field.label));
    if (group && group.picked !== field.value.trim().toLowerCase()) stillOpen.push(field.label);
  }
  let rescued = 0;
  for (const entry of report.results.filter((result) => result.status === "partial" || result.status === "missing" || result.status === "error")) {
    const field = args.pack.fields.find((candidate) => candidate.label === entry.label);
    if (!field?.value || field.type === "file") continue;
    const picked = (await typeIntoCombobox(form, field.label, field.value).catch(() => false)) || (await clickYesNo(form, field.label, field.value).catch(() => false)) || (await clickRadioOption(form, field).catch(() => false)) || (await fillField(form, field.label, field.value).catch(() => false));
    if (picked) rescued += 1;
    // A form with several pages shows only some of the questions at a time; one that is nowhere on this page is not a gap in it.
    else if (await mentions(form, field.label)) stillOpen.push(entry.label);
  }

  // Place searches (Lever's location box) need a suggestion picked; the in-page fill only types the text.
  for (const field of args.pack.fields) {
    if (field.type !== "text" || !field.value || !LOCATION_LABEL.test(field.label)) continue;
    await pickLocation(form, field.fieldName, field.label, field.value).catch(() => false);
  }

  // A required Country box is not one of the posting's questions; the profile usually settles it.
  const country = inferCountry(args.profile, args.pack.fields.find((field) => field.value && LOCATION_LABEL.test(field.label))?.value || "");
  if (country && (await form.getByRole("combobox", { name: /^country\b/i }).count())) await typeIntoCombobox(form, "Country", country).catch(() => false);
  return { filled: report.filled + rescued, total: pageNumber === 1 ? report.total : 0, stillOpen };
}

const mentions = async (form: Page | Frame, label: string) => (await form.getByText(label.replace(/[✱*]/g, "").replace(/\s+/g, " ").trim().slice(0, 60), { exact: false }).count().catch(() => 0)) > 0;

/** What a tab left with the applicant looks like now: finished, still stopped, or ready for the agent to carry on. */
export async function inspectHeldPage(page: Page, resumeName = "") {
  const form = await findForm(page);
  const state = await pageState(page, form);
  return { form, confirmation: (await canGoOn(form)) ? "" : confirmationIn(state.text), blockers: pageBlockers(state.text, state.url, state.challenge), missing: await openFields(form, resumeName), fields: await visibleFieldCount(form), url: state.url };
}

/** The values now in the form, to tell when the applicant has stopped typing. Used for comparison only and never stored. */
export const heldValues = (form: Page | Frame) =>
  form.evaluate(`(function(){${DEEP}return deep('input:not([type=hidden]):not([type=password]),textarea,select').map(function(e){return e.type==='checkbox'||e.type==='radio'?String(e.checked):e.value;}).join('\\u0001');})()`).then(String).catch(() => "");

/** What the applicant typed for a question the agent could not answer, so it can be remembered. Choices come back as their visible text. */
export async function readField(form: Page | Frame, label: string): Promise<string> {
  const target = form.getByLabel(label.replace(/[✱*]/g, "").trim()).first();
  if (!(await target.count().catch(() => 0))) return "";
  return target.evaluate((node) => {
    if (node instanceof HTMLSelectElement) return node.selectedOptions[0]?.text.trim() || "";
    if (node instanceof HTMLTextAreaElement) return node.value.trim();
    if (node instanceof HTMLInputElement && /^(text|email|tel|url|number|date)$/.test(node.type)) return node.value.trim();
    return "";
  }).catch(() => "");
}
