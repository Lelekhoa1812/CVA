import { load } from "cheerio";
import { guardedFetchText } from "@/lib/net/public-url";
import { classifyLeadLiveness, mainContentOf } from "@/lib/career/liveness";
import { reviewLiveness } from "@/lib/jev/decisions";
import {
  buildFallbackJobUnderstanding,
  extractJobUnderstandingWithLlm,
  mergeKeywordsForAts,
} from "@/lib/career/job-understanding";
import type { EnrichedLeadFacts } from "@/lib/career/types";
import {
  cleanText,
  firstSentence,
  inferEmploymentType,
  inferRemotePolicy,
  parseSalaryRange,
  uniqueStrings,
} from "@/lib/career/utils";
import { ApplicationEventModel } from "@/lib/models/ApplicationEvent";
import { JobLeadModel } from "@/lib/models/JobLead";

function extractReadableText(html: string) {
  const $ = load(html);
  // Root Cause: Script/style and hydration blobs were being tokenized as "keywords" and gap titles.
  // Logic: Remove non-human-readable subtrees before taking text, then fall back to the same candidate selectors.
  $("script, style, noscript, svg, template, [aria-hidden='true']").remove();
  const candidates = [
    "main",
    "article",
    "[data-job-description]",
    ".description",
    ".job-description",
    "body",
  ];

  for (const selector of candidates) {
    const text = cleanText($(selector).first().text());
    if (text.length > 240) {
      return text;
    }
  }

  return cleanText($.text());
}

async function fetchLeadDetailHtml(url: string) {
  // The URL came from a scraped listing, so it is checked as a public http(s) address on every redirect hop and the page is size-capped.
  const response = await guardedFetchText(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Safari/537.36",
      "Accept-Language": "en-AU,en;q=0.9",
    },
    signal: AbortSignal.timeout(10_000),
    maxBytes: 2_000_000,
  });

  return {
    statusCode: response.status,
    finalUrl: response.url,
    html: response.body,
  };
}

function deriveCompanySignals(description: string, salaryText: string, remotePolicy: string) {
  const body = description.toLowerCase();
  return uniqueStrings([
    salaryText ? "salary transparency" : "",
    remotePolicy ? `${remotePolicy} policy` : "",
    body.includes("customer") ? "customer-facing scope" : "",
    body.includes("ownership") ? "ownership culture" : "",
    body.includes("agent") || body.includes("automation") ? "agentic systems focus" : "",
    body.includes("ai") || body.includes("machine learning") ? "applied ai scope" : "",
  ]);
}

export async function enrichLead(userId: string, leadId: string) {
  const lead = await JobLeadModel.findOne({ _id: leadId, userId });
  if (!lead) {
    throw new Error("Lead not found.");
  }

  const detailUrl = lead.applicationUrl || lead.listingUrl;
  // A description the person pasted, or one already read in full, is never replaced by a thinner page.
  const stored = lead.canonicalJobDescription || "";
  let page = "";
  let finalUrl = detailUrl;
  let statusCode = 0;
  let parts: { mainText?: string; headings: string[] } = { headings: [] };

  try {
    const detail = await fetchLeadDetailHtml(detailUrl);
    statusCode = detail.statusCode;
    finalUrl = detail.finalUrl;
    page = extractReadableText(detail.html);
    parts = mainContentOf(detail.html);
  } catch {
    // Network failures should not block the orchestration path; we fall back to the already captured lead text.
  }

  const readable = statusCode >= 200 && statusCode < 300 && page.length > 240;
  const description = stored.length < 300 && readable && page.length > stored.length ? page : stored || cleanText([lead.title, lead.snippet, lead.location].filter(Boolean).join(". "));

  const ruleLive = classifyLeadLiveness({
    bodyText: page || description,
    finalUrl,
    statusCode,
    ...parts,
  });
  // Jev (when enabled) can only soften a body-phrase "expired" or confirm a very clear "closed"; it never marks a listing active.
  const live = await reviewLiveness(ruleLive, page || description, { statusCode, signal: AbortSignal.timeout(12_000) });
  const salary = parseSalaryRange(description);
  const salaryText =
    salary.minimum || salary.maximum
      ? `${salary.currency || "AUD"} ${salary.minimum || 0}${salary.maximum && salary.maximum !== salary.minimum ? `-${salary.maximum}` : ""}`
      : lead.salaryText || "";
  const remotePolicy = inferRemotePolicy(description, lead.location);
  const employmentType = inferEmploymentType(description);

  let jobUnderstanding = await extractJobUnderstandingWithLlm({
    title: lead.title,
    company: lead.company,
    location: lead.location,
    description,
  });
  if (!jobUnderstanding) {
    jobUnderstanding = buildFallbackJobUnderstanding({
      title: lead.title,
      snippet: lead.snippet,
      description,
    });
  }
  const extractedKeywords = mergeKeywordsForAts(jobUnderstanding, 14);
  const companySignals = uniqueStrings([
    ...deriveCompanySignals(description, salaryText, remotePolicy),
    ...jobUnderstanding.companySignals,
  ]);

  const enriched: EnrichedLeadFacts = {
    canonicalJobDescription: description,
    jobUnderstanding,
    extractedKeywords,
    salaryText,
    remotePolicy,
    employmentType,
    companySignals,
    liveStatus: live.liveStatus,
  };

  if (description.length > stored.length) lead.canonicalJobDescription = description;
  lead.jobUnderstanding = jobUnderstanding;
  lead.extractedKeywords = extractedKeywords;
  lead.salaryText = salaryText;
  lead.remotePolicy = remotePolicy;
  lead.employmentType = employmentType;
  lead.companySignals = companySignals;
  lead.liveStatus = live.liveStatus;
  lead.lifecycleState = "enriched";
  lead.lastWorkflowAt = new Date();
  await lead.save();

  await ApplicationEventModel.create({
    userId,
    leadId: lead._id,
    type: "enriched",
    payload: {
      liveReason: live.reason,
      salaryText,
      remotePolicy,
      keyTakeaway: firstSentence(description),
    },
  });

  return { lead, enriched };
}
