import { load } from "cheerio";
import { cleanText } from "./utils";

/** The advert's own part of a page: its headings and main content, without scripts, sidebars or hidden blocks. */
export function mainContentOf(html: string) {
  const $ = load(html);
  $("script, style, noscript, svg, template, aside, [aria-hidden='true']").remove();
  const headings = $("h1, h2").map((_, element) => cleanText($(element).text())).get().filter(Boolean).slice(0, 8);
  const mainText = cleanText($("main, article, [data-job-description]").first().text());
  return { mainText: mainText.length > 240 ? mainText : undefined, headings };
}

type LivenessInput = {
  bodyText: string;
  finalUrl: string;
  statusCode?: number;
  /** The page's main content, when the caller can separate it from sidebars and footers. Closed notices are read here first. */
  mainText?: string;
  /** The page's top headings. */
  headings?: string[];
};

/** A closed notice about this advert itself: "this job has expired", "applications have closed". */
const THIS_ADVERT_CLOSED = [
  /\bthis (?:job|role|position|vacancy|advert|advertisement|listing|posting) (?:has|have) (?:now |already )?(?:expired|been (?:filled|closed|removed))(?![\w-])/,
  /\bthis (?:job|role|position|vacancy|advert|advertisement|listing|posting) (?:is|was|are|were) (?:now |already )?(?:closed|filled|expired|removed|no longer (?:available|open|accepting applications|advertised|listed|exists?))(?![\w-])/,
  /\b(?:job|role|position|page|posting) you(?:'re| are) looking for (?:is|has) (?:no longer (?:open|available|exists?)|been (?:filled|removed|closed))(?![\w-])/,
  /\bapplications? (?:for this (?:job|role|position|vacancy) )?(?:are|is|have|has) (?:now |already |been )*closed(?![\w-])/,
];

/** A closed notice that does not name this advert. It counts as closed only when no apply control sits beside it. */
const ANOTHER_JOB_CLOSED = /\bno longer accepting applications(?![\w-])|\b(?:job|role|position|vacancy|opening|listing)s? (?:has been filled|has closed|is (?:now )?closed|is (?:now )?no longer (?:available|open|advertised|exists?))(?![\w-])|\b(?:job|role|position|vacancy|opening) no longer (?:available|open|advertised|exists?)(?![\w-])/;

/** A sentence that says the role is open, or is about another role or a programme, is not a closed notice about this advert. */
const CONTRAST = /\b(?:but|however|although|though|whereas|while|other|another|elsewhere|still|remains?|is open|are open)\b|\bclosed (?:for|to) (?!this\b)/;

/** A "not found" heading or opening line: a soft 404 that returns HTTP 200. A footer offering help on a missing page does not count. */
const NOT_FOUND_START = /^(?:page|job|listing|role|position) not found\b/;

const APPLY_CONTROL = /\bapply\b|\bsubmit application\b|\bstart your application\b/;

function sentences(text: string) {
  return text.split(/(?<=[.!?])\s+|\n+/).map((item) => item.trim()).filter(Boolean);
}

function hasNotice(parts: string[], patterns: RegExp[]) {
  return parts.some((part) => sentences(part).some((sentence) => patterns.some((pattern) => pattern.test(sentence)) && !CONTRAST.test(sentence)));
}

export function classifyLeadLiveness(input: LivenessInput) {
  const bodyText = cleanText(input.bodyText).toLowerCase();
  const finalUrl = cleanText(input.finalUrl).toLowerCase();
  const statusCode = input.statusCode || 0;
  const mainText = cleanText(input.mainText).toLowerCase() || bodyText;
  const headings = (input.headings || []).map((heading) => cleanText(heading).toLowerCase()).filter(Boolean);

  if (statusCode === 404 || statusCode === 410) {
    return { liveStatus: "expired" as const, reason: `The listing returned HTTP ${statusCode}.` };
  }

  if (finalUrl.includes("error=true")) {
    return { liveStatus: "expired" as const, reason: "The job board redirected to a closed-listing URL." };
  }

  if (headings.some((heading) => NOT_FOUND_START.test(heading)) || NOT_FOUND_START.test(mainText.slice(0, 120))) {
    return { liveStatus: "expired" as const, reason: "The page is a not-found page." };
  }

  // The main content and headings are read first, so a sidebar of similar roles or a footer cannot close this advert.
  const primary = [...headings, mainText];
  // "Applications have closed. Apply for other roles" has an apply link too, so a closed notice is read before looking for one.
  if (hasNotice(primary, THIS_ADVERT_CLOSED)) {
    return { liveStatus: "expired" as const, reason: "The page says this job or its applications have closed." };
  }

  if (hasNotice(primary, [ANOTHER_JOB_CLOSED])) {
    if (APPLY_CONTROL.test(bodyText)) {
      return { liveStatus: "uncertain" as const, reason: "The page has a closed-job phrase that does not clearly name this job, beside an application control. Check the listing." };
    }
    return { liveStatus: "expired" as const, reason: "The page says the job is closed." };
  }

  if (bodyText.length < 220) {
    return { liveStatus: "uncertain" as const, reason: "The detail page had too little readable content." };
  }

  if (APPLY_CONTROL.test(bodyText)) {
    return { liveStatus: "active" as const, reason: "The page still exposes an application control." };
  }

  return { liveStatus: "uncertain" as const, reason: "The page loaded, but application signals were inconclusive." };
}
