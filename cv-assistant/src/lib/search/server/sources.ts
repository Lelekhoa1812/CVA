import { load, type CheerioAPI } from "cheerio";
import type {
  JobSearchResult,
  SearchRequest,
  SearchSource,
  SourceProgressStatus,
} from "@/lib/search/types";
import { SOURCE_LABELS } from "@/lib/search/types";
import { discoverFallbackUrls } from "@/lib/search/server/fallback";
import {
  absoluteUrl,
  buildDedupeKey,
  buildDuplicateGroupKey,
  buildResultId,
  canonicalizeUrl,
  chooseApplicationUrl,
  cleanText,
  computeSearchQueryMatch,
  decodeHtmlEntities,
  detectBlockedPage,
  extractApplyLink,
  hasWholeWord,
  sharesNoTitleTerm,
  stripHtmlTags,
  truncateText,
} from "@/lib/search/server/utils";

type GenericSource = Exclude<SearchSource, "linkedin">;

type ProgressEmitter = (event: {
  type: "source-progress";
  source: SearchSource;
  status: SourceProgressStatus;
  pagesScanned: number;
  resultsFound: number;
  message?: string;
  blockedReason?: string;
}) => void;

type SourceContext = {
  request: SearchRequest;
  signal?: AbortSignal;
  emitProgress: ProgressEmitter;
};

type SearchCard = {
  title: string;
  company: string;
  location: string;
  postedText: string;
  snippet: string;
  listingUrl: string;
};

type GenericSearchLink = {
  title: string;
  listingUrl: string;
  context: string;
  companyHint?: string;
  locationHint?: string;
  postedHint?: string;
};

type GenericSourceConfig = {
  buildSearchUrl: (request: SearchRequest, page: number) => string;
  matchesListingUrl: (url: string) => boolean;
  pageSize: number;
};

/** One page that never answers must not hold up the other job boards. */
const PAGE_TIMEOUT_MS = Number(process.env.SEARCH_PAGE_TIMEOUT_MS) || 12_000;

async function fetchHtml(url: string, signal?: AbortSignal): Promise<{ status: number; body: string }> {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Safari/537.36",
      "Accept-Language": "en-AU,en;q=0.9",
    },
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(PAGE_TIMEOUT_MS)]) : AbortSignal.timeout(PAGE_TIMEOUT_MS),
    cache: "no-store",
  });

  return {
    status: response.status,
    body: await response.text(),
  };
}

// Root Cause vs Logic:
// Root Cause: Some job boards briefly return bot-defense responses (for example 403/429 pages) even though the same
// request succeeds moments later, so a single retry still leaks false-positive source blocks into the stream.
// Logic: Allow up to five bounded retries after the first blocked response and add a short backoff so transient board
// protection has time to clear before we permanently mark the fetch as blocked.
async function fetchHtmlWithBlockedRetry(
  source: SearchSource,
  url: string,
  signal?: AbortSignal,
): Promise<{
  response: { status: number; body: string };
  blocked: ReturnType<typeof detectBlockedPage>;
}> {
  const maxRetries = 5;
  let attempts = 0;

  while (true) {
    const response = await fetchHtml(url, signal);
    const blocked = detectBlockedPage(source, response.status, response.body);
    if (!blocked.blocked && response.status >= 400) {
      throw new Error(`${source.toUpperCase()} returned HTTP ${response.status}.`);
    }
    if (!blocked.blocked || attempts >= maxRetries) {
      return { response, blocked };
    }

    attempts += 1;
    const backoffMs = Math.min(1500, 250 * attempts);
    await new Promise<void>((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason instanceof Error ? signal.reason : new Error("Search aborted."));
        return;
      }

      const onAbort = () => {
        clearTimeout(timeout);
        reject(signal?.reason instanceof Error ? signal.reason : new Error("Search aborted."));
      };

      const timeout = setTimeout(() => {
        signal?.removeEventListener?.("abort", onAbort);
        resolve();
      }, backoffMs);

      signal?.addEventListener?.("abort", onAbort, { once: true });
    });
  }
}

function slugifyPathSegment(value: string) {
  const slug = cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return slug || "australia";
}

// Motivation vs Logic:
// Motivation: We now support several public boards whose search URLs, pagination knobs, and job-link patterns all
// differ, but the crawl lifecycle should still stay shared.
// Logic: Keep those per-board details in one registry so the generic adapter can paginate, discover links, and fall
// back consistently without growing a new branch of bespoke crawling code for each source.
const GENERIC_SOURCE_CONFIGS: Record<GenericSource, GenericSourceConfig> = {
  seek: {
    buildSearchUrl(request, page) {
      const params = new URLSearchParams({
        keywords: request.jobTitle,
        where: request.location,
      });
      if (page > 1) {
        params.set("page", String(page));
      }
      return `https://www.seek.com.au/jobs?${params.toString()}`;
    },
    matchesListingUrl: (url) => url.includes("/job/"),
    pageSize: 20,
  },
  indeed: {
    buildSearchUrl(request, page) {
      const params = new URLSearchParams({
        q: request.jobTitle,
        l: request.location,
      });
      if (page > 1) {
        params.set("start", String((page - 1) * 10));
      }
      return `https://au.indeed.com/jobs?${params.toString()}`;
    },
    matchesListingUrl: (url) => url.includes("/viewjob") || url.includes("/rc/clk"),
    pageSize: 10,
  },
  careerone: {
    buildSearchUrl(request, page) {
      const path = `https://www.careerone.com.au/jobs-in-${slugifyPathSegment(request.location)}/keyword-${slugifyPathSegment(request.jobTitle)}`;
      if (page <= 1) {
        return path;
      }

      return `${path}?${new URLSearchParams({ page: String(page) }).toString()}`;
    },
    matchesListingUrl: (url) => url.includes("/jobview/"),
    pageSize: 20,
  },
  adzuna: {
    buildSearchUrl(request, page) {
      const params = new URLSearchParams({
        what: request.jobTitle,
        where: request.location,
      });
      if (page > 1) {
        params.set("p", String(page));
      }
      return `https://www.adzuna.com.au/search?${params.toString()}`;
    },
    matchesListingUrl: (url) => url.includes("/land/ad/"),
    pageSize: 10,
  },
  talent: {
    buildSearchUrl(request, page) {
      const params = new URLSearchParams({
        k: request.jobTitle,
        l: request.location,
      });
      if (page > 1) {
        params.set("p", String(page));
      }
      return `https://au.talent.com/jobs?${params.toString()}`;
    },
    matchesListingUrl: (url) => url.includes("/view?id="),
    pageSize: 20,
  },
};

function buildLinkedInSearchUrl(request: SearchRequest, start: number) {
  const params = new URLSearchParams({
    keywords: request.jobTitle,
    location: request.location,
    start: String(start),
  });

  const postedMap = {
    "24h": "r86400",
    "3d": "r259200",
    "7d": "r604800",
    "14d": "r1209600",
    "30d": "r2592000",
  } as const;
  const workplaceMap = {
    onsite: "1",
    remote: "2",
    hybrid: "3",
  } as const;
  const employmentMap = {
    "full-time": "F",
    "part-time": "P",
    contract: "C",
    internship: "I",
  } as const;

  if (request.filters.postedWithin in postedMap) {
    params.set("f_TPR", postedMap[request.filters.postedWithin as keyof typeof postedMap]);
  }
  if (request.filters.workplaceMode in workplaceMap) {
    params.set("f_WT", workplaceMap[request.filters.workplaceMode as keyof typeof workplaceMap]);
  }
  if (request.filters.employmentType in employmentMap) {
    params.set("f_JT", employmentMap[request.filters.employmentType as keyof typeof employmentMap]);
  }

  return `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params.toString()}`;
}

function parseLinkedInSearchCards(html: string): SearchCard[] {
  const $ = load(html);
  const cards: SearchCard[] = [];

  $(".base-search-card").each((_, element) => {
    const card = $(element);
    const link = absoluteUrl(card.find("a.base-card__full-link[href]").first().attr("href") || "", "https://www.linkedin.com");
    const title = cleanText(card.find(".base-search-card__title").first().text());
    if (!link || !title) return;

    cards.push({
      title,
      company: cleanText(card.find(".base-search-card__subtitle").first().text()),
      location: cleanText(card.find(".job-search-card__location").first().text()),
      postedText: cleanText(card.find("time").first().text()),
      snippet: cleanText(card.find(".job-posting-benefits__text").first().text()),
      listingUrl: canonicalizeUrl(link),
    });
  });

  return cards;
}

function parseLinkedInDetailPage(html: string, listingUrl: string) {
  const $ = load(html);
  let description = "";

  for (const selector of [
    "div.show-more-less-html__markup",
    "div.description__text",
    "div.core-section-container__content",
  ]) {
    const text = cleanText($(selector).first().text());
    if (text) {
      description = text;
      break;
    }
  }

  const applyTarget = extractApplyLink("linkedin", contentAnchors($), listingUrl);

  return {
    title: cleanText($(".topcard__title").first().text()),
    company: cleanText($("a.topcard__org-name-link").first().text()),
    location: cleanText($(".topcard__flavor--bullet").first().text()),
    postedText: cleanText($("span.posted-time-ago__text").first().text()),
    snippet: truncateText(description),
    applicationUrl: applyTarget.applicationUrl,
    applicationUrlType: applyTarget.applicationUrlType,
  };
}

function buildSourceSearchUrl(
  source: GenericSource,
  request: SearchRequest,
  page = 1,
) {
  return GENERIC_SOURCE_CONFIGS[source].buildSearchUrl(request, page);
}

/** Links in the header, navigation or footer are site chrome, so they are never a job's apply link. */
const SITE_CHROME = "header, footer, nav, [role='banner'], [role='contentinfo'], [role='navigation']";

function contentAnchors($: CheerioAPI): Array<{ label: string; href: string }> {
  return $("a[href]")
    .toArray()
    .filter((element) => $(element).closest(SITE_CHROME).length === 0)
    .map((element) => ({ label: $(element).text(), href: $(element).attr("href") || "" }));
}

/** The text of a card with a line break wherever the page starts a new block, so each line stays one value. */
const BLOCK_BREAK_TAGS = /<\/?(?:address|article|aside|br|dd|div|dl|dt|footer|h[1-6]|header|hr|li|main|ol|p|section|tr|ul)\b[^>]*>/gi;
export function blockLines(html: string): string {
  return decodeHtmlEntities(html.replace(BLOCK_BREAK_TAGS, "\n").replace(/<[^>]+>/g, " "))
    .split(/\n+/)
    .map((line) => cleanText(line))
    .filter(Boolean)
    .join("\n");
}

const SEEK_CONTEXT_LOCATION_TOKENS = [
  "vic",
  "nsw",
  "qld",
  "sa",
  "wa",
  "tas",
  "act",
  "nt",
  "melbourne",
  "sydney",
  "brisbane",
  "perth",
  "adelaide",
  "hobart",
  "canberra",
  "remote",
  "hybrid",
  "onsite",
  "on-site",
  "work from home",
  "in office",
];
const MAX_SEEK_COMPANY_LENGTH = 60;
const MAX_SEEK_LOCATION_LENGTH = 60;

// A location line is a short line naming a place or work style, matched on whole words ("sa" is not in "Saas").
function isSeekLocationLine(value: string): boolean {
  return value.length <= MAX_SEEK_LOCATION_LENGTH && SEEK_CONTEXT_LOCATION_TOKENS.some((token) => hasWholeWord(value, token));
}

// Only a date-shaped value is a posted date: "3d ago", "Posted 2 days ago", "Yesterday", "2026-12-21".
const POSTED_DATE_SHAPE =
  /^(?:posted|listed)?\s*(?:(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:m|h|d|w|mo|y|mins?|minutes?|hrs?|hours?|days?|weeks?|months?|years?)\s+ago|today|yesterday|just posted|new to you|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[a-z]{3,9}\s+\d{4})$/i;

function isPostedTimeLine(value: string): boolean {
  return POSTED_DATE_SHAPE.test(cleanText(value));
}

function isSeekMetaLine(value: string): boolean {
  const normalized = value.toLowerCase();
  return (
    normalized.includes("this is a") ||
    normalized.includes("featured") ||
    normalized.includes("immediate start") ||
    normalized.includes("subclassification") ||
    normalized.includes("classification") ||
    normalized.includes("per year") ||
    normalized.includes("per annum") ||
    normalized.includes("new to you") ||
    normalized.includes("join") ||
    value.includes("$") ||
    value.startsWith("*")
  );
}

function isLikelySeekCompanyLine(value: string): boolean {
  if (!value) return false;
  if (value.length > MAX_SEEK_COMPANY_LENGTH) return false;
  if (value.includes("$")) return false;
  return !isSeekLocationLine(value) && !isPostedTimeLine(value) && !isSeekMetaLine(value);
}

function extractSeekContextDetails(context: string, title: string) {
  const normalized = context.replace(/\r/g, "\n");
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const rawLine of normalized.split(/\n+/)) {
    const line = cleanText(rawLine);
    if (!line || line === title || seen.has(line)) continue;
    seen.add(line);
    lines.push(line);
  }

  const postedHint = lines.find((line) => isPostedTimeLine(line)) || "";
  const locationHint = lines.find((line) => isSeekLocationLine(line)) || "";
  let companyHint = "";
  const locationIndex = lines.findIndex((line) => isSeekLocationLine(line));
  if (locationIndex > 0) {
    const candidate = lines[locationIndex - 1];
    if (isLikelySeekCompanyLine(candidate)) {
      companyHint = candidate;
    }
  }
  if (!companyHint) {
    companyHint = lines.find((line) => isLikelySeekCompanyLine(line)) || "";
  }

  return { companyHint, locationHint, postedHint };
}

// Root Cause vs Logic:
// Root cause: Job boards put page controls inside listing links, so the link text can be "Show more" rather than a job title.
// Logic: Treat control labels as having no title. A later link to the same listing can still supply the real title, and
// crawlLandingPage skips a listing only when neither the link nor its detail page gives one.
const UI_CONTROL_LABELS = new Set([
  "apply",
  "apply now",
  "details",
  "learn more",
  "load more",
  "more",
  "read more",
  "see all",
  "see more",
  "show less",
  "show more",
  "view",
  "view all",
  "view details",
  "view job",
  "view more",
]);

function isUiControlLabel(value: string): boolean {
  return UI_CONTROL_LABELS.has(value.toLowerCase().replace(/[^a-z]+/g, " ").trim());
}

function parseSourceSearchLinks(
  source: GenericSource,
  html: string,
  baseUrl: string,
): GenericSearchLink[] {
  const $ = load(html);
  const linksByListing = new Map<string, GenericSearchLink>();
  const sourceConfig = GENERIC_SOURCE_CONFIGS[source];

  $("a[href]").each((_, element) => {
    const href = absoluteUrl($(element).attr("href") || "", baseUrl);
    const label = cleanText($(element).text()) || cleanText($(element).attr("title"));
    if (!label || !href) return;
    if (!sourceConfig.matchesListingUrl(href)) return;

    const title = isUiControlLabel(label) ? "" : label;
    const canonical = canonicalizeUrl(href);
    const existing = linksByListing.get(canonical);
    if (existing) {
      if (!existing.title && title) existing.title = title;
      return;
    }

    // Line breaks are kept, so a SEEK card's company, location and date are separate lines when the detail page fails.
    // The card is the article or list item around the link. A bare wrapper <div> holds only the title, so it is a fallback.
    const card = $(element).closest("article, li").first();
    const context = blockLines((card.length ? card : $(element).closest("div")).html() || "") || label;
    const { companyHint, locationHint, postedHint } =
      source === "seek" ? extractSeekContextDetails(context, label) : { companyHint: "", locationHint: "", postedHint: "" };
    linksByListing.set(canonical, { title, listingUrl: canonical, context, companyHint, locationHint, postedHint });
  });

  return [...linksByListing.values()];
}

function findJobPostingPayload(payload: unknown): Record<string, unknown> | null {
  if (Array.isArray(payload)) {
    for (const item of payload) {
      const found = findJobPostingPayload(item);
      if (found) return found;
    }
    return null;
  }

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    if (record["@type"] === "JobPosting") return record;
    for (const value of Object.values(record)) {
      const found = findJobPostingPayload(value);
      if (found) return found;
    }
  }

  return null;
}

function extractJsonLdPayload($: CheerioAPI): Record<string, unknown> | null {
  const scripts = $("script[type='application/ld+json']").toArray();
  for (const script of scripts) {
    const raw = $(script).text();
    if (!raw) continue;
    try {
      const payload = JSON.parse(raw) as unknown;
      const found = findJobPostingPayload(payload);
      if (found) return found;
    } catch {
      continue;
    }
  }
  return null;
}

function parseGenericDetailPage(
  source: GenericSource,
  html: string,
  listingUrl: string,
) {
  const $ = load(html);
  const payload = extractJsonLdPayload($);

  // Root Cause vs Logic:
  // Root cause: JSON-LD descriptions occasionally include markup, which leaves tags in UI snippets.
  // Logic: Strip those tags before we normalize/truncate so the rendered text stays readable.
  const description =
    payload && typeof payload.description === "string"
      ? stripHtmlTags(payload.description)
      : stripHtmlTags($("meta[name='description']").attr("content"));

  const applyTarget = extractApplyLink(source, contentAnchors($), listingUrl);

  let location = "";
  // schema.org allows one place or a list of them, and an address may be a plain line of text.
  const places = (Array.isArray(payload?.jobLocation) ? payload.jobLocation : [payload?.jobLocation]) as Array<{ address?: unknown } | null | undefined>;
  location = [...new Set(places.slice(0, 3).map((place) => {
    const address = place?.address;
    if (typeof address === "string") return cleanText(decodeHtmlEntities(address));
    const parts = (address || {}) as Record<string, unknown>;
    return cleanText(decodeHtmlEntities([parts.addressLocality, parts.addressRegion, parts.addressCountry].filter((value): value is string => typeof value === "string").join(" ")));
  }).filter(Boolean))].join(" / ");

  let company = "";
  if (
    payload?.hiringOrganization &&
    typeof payload.hiringOrganization === "object" &&
    !Array.isArray(payload.hiringOrganization) &&
    typeof (payload.hiringOrganization as { name?: unknown }).name === "string"
  ) {
    company = cleanText(decodeHtmlEntities((payload.hiringOrganization as { name: string }).name));
  }

  if (typeof payload?.hiringOrganization === "string") company = cleanText(decodeHtmlEntities(payload.hiringOrganization));

  const employmentType =
    payload && typeof payload.employmentType === "string" ? cleanText(payload.employmentType) : "";
  const title = payload && typeof payload.title === "string" ? cleanText(decodeHtmlEntities(payload.title)) : "";
  const postedText =
    payload && typeof payload.datePosted === "string" ? cleanText(payload.datePosted) : "";

  return {
    title,
    company,
    location,
    postedText,
    snippet: truncateText([description, employmentType].filter(Boolean).join(" ")),
    applicationUrl: applyTarget.applicationUrl,
    applicationUrlType: applyTarget.applicationUrlType,
  };
}

function buildResult(
  partial: Omit<JobSearchResult, "id" | "dedupeKey" | "duplicateGroupKey">,
): JobSearchResult {
  const duplicateGroupKey = buildDuplicateGroupKey(partial);
  const dedupeKey = buildDedupeKey(partial);
  return {
    ...partial,
    dedupeKey,
    duplicateGroupKey,
    id: buildResultId(dedupeKey),
  };
}

export async function* crawlLinkedIn({
  request,
  signal,
  emitProgress,
}: SourceContext): AsyncGenerator<JobSearchResult> {
  let resultsFound = 0;
  let pagesScanned = 0;

  emitProgress({
    type: "source-progress",
    source: "linkedin",
    status: "running",
    pagesScanned,
    resultsFound,
    message: "Scanning public guest listings.",
  });

  for (let start = 0; start < request.maxResultsPerSource; start += 10) {
    signal?.throwIfAborted?.();

    const { response: searchResponse, blocked } = await fetchHtmlWithBlockedRetry(
      "linkedin",
      buildLinkedInSearchUrl(request, start),
      signal,
    );
    if (blocked.blocked) {
      emitProgress({
        type: "source-progress",
        source: "linkedin",
        status: "blocked",
        pagesScanned,
        resultsFound,
        message: "LinkedIn blocked the guest crawl.",
        blockedReason: blocked.blockedReason,
      });
      return;
    }

    const cards = parseLinkedInSearchCards(searchResponse.body);
    if (!cards.length) break;

    pagesScanned += 1;
    emitProgress({
      type: "source-progress",
      source: "linkedin",
      status: "running",
      pagesScanned,
      resultsFound,
      message: "Reading LinkedIn cards.",
    });

    for (const card of cards) {
      signal?.throwIfAborted?.();
      if (resultsFound >= request.maxResultsPerSource) break;

      let detail: ReturnType<typeof parseLinkedInDetailPage> | null = null;
      try {
        const { response: detailResponse, blocked: detailBlocked } = await fetchHtmlWithBlockedRetry(
          "linkedin",
          card.listingUrl,
          signal,
        );
        if (!detailBlocked.blocked) {
          detail = parseLinkedInDetailPage(detailResponse.body, card.listingUrl);
        }
      } catch {
        if (signal?.aborted) {
          throw signal.reason instanceof Error ? signal.reason : new Error("Search aborted.");
        }
        detail = null;
      }

      const applyTarget = chooseApplicationUrl(
        "linkedin",
        detail?.applicationUrl,
        card.listingUrl,
      );

      const result = buildResult({
        source: "linkedin",
        title: detail?.title || card.title,
        company: detail?.company || card.company,
        location: detail?.location || card.location,
        postedText: detail?.postedText || card.postedText,
        snippet: detail?.snippet || card.snippet,
        listingUrl: card.listingUrl,
        applicationUrl: applyTarget.applicationUrl,
        applicationUrlType: detail?.applicationUrlType || applyTarget.applicationUrlType,
        searchQueryMatch: computeSearchQueryMatch(
          request.jobTitle,
          [card.title, card.company, detail?.snippet || "", card.location],
          request,
        ),
      });

      resultsFound += 1;
      emitProgress({
        type: "source-progress",
        source: "linkedin",
        status: "running",
        pagesScanned,
        resultsFound,
        message: "Streaming LinkedIn matches.",
      });
      yield result;
    }

    if (cards.length < 10 || resultsFound >= request.maxResultsPerSource) break;
  }

  emitProgress({
    type: "source-progress",
    source: "linkedin",
    status: "complete",
    pagesScanned,
    resultsFound,
    message: "LinkedIn scan finished.",
  });
}

async function crawlLandingPage(
  source: GenericSource,
  request: SearchRequest,
  landingUrl: string,
  landingHtml: string,
  signal: AbortSignal | undefined,
  emitProgress: ProgressEmitter,
  initialPagesScanned: number,
  initialResultsFound: number,
  seenListings: Set<string>,
): Promise<{
  results: JobSearchResult[];
  pagesScanned: number;
  resultsFound: number;
  discoveredLinks: number;
}> {
  const pagesScanned = initialPagesScanned + 1;
  let resultsFound = initialResultsFound;

  emitProgress({
    type: "source-progress",
    source,
    status: "running",
    pagesScanned,
    resultsFound,
    message: `Inspecting ${SOURCE_LABELS[source]} search page ${pagesScanned}.`,
  });

  const links = parseSourceSearchLinks(source, landingHtml, landingUrl).filter((link) => {
    if (seenListings.has(link.listingUrl)) {
      return false;
    }
    seenListings.add(link.listingUrl);
    return true;
  });
  const results: JobSearchResult[] = [];

  for (const link of links) {
    signal?.throwIfAborted?.();
    if (resultsFound >= request.maxResultsPerSource) break;

    let detail:
      | ReturnType<typeof parseGenericDetailPage>
      | null = null;
    try {
      const { response: detailResponse, blocked: detailBlocked } = await fetchHtmlWithBlockedRetry(
        source,
        link.listingUrl,
        signal,
      );
      if (!detailBlocked.blocked) {
        detail = parseGenericDetailPage(source, detailResponse.body, link.listingUrl);
      }
    } catch {
      if (signal?.aborted) {
        throw signal.reason instanceof Error ? signal.reason : new Error("Search aborted.");
      }
      detail = null;
    }

    const applyTarget = chooseApplicationUrl(source, detail?.applicationUrl, link.listingUrl);
    const title = detail?.title || link.title;
    // A listing with no title from its detail page or its link text (for example, a bare "Show more" control) is skipped
    // rather than shown under that label.
    if (!title) continue;
    // CareerOne ignores the keyword in its search URL, so drop listings that share no word with the searched title.
    if (source === "careerone" && sharesNoTitleTerm(request.jobTitle, [title, link.context])) continue;

    const result = buildResult({
      source,
      title,
      company: detail?.company || link.companyHint || "",
      location: detail?.location || link.locationHint || "",
      postedText: detail?.postedText || link.postedHint || "",
      snippet: detail?.snippet || truncateText(link.context),
      listingUrl: link.listingUrl,
      applicationUrl: applyTarget.applicationUrl,
      applicationUrlType: detail?.applicationUrlType || applyTarget.applicationUrlType,
      searchQueryMatch: computeSearchQueryMatch(
        request.jobTitle,
        [title, detail?.company || link.companyHint || "", link.context],
        request,
      ),
    });

    resultsFound += 1;
    emitProgress({
      type: "source-progress",
      source,
      status: "running",
      pagesScanned,
      resultsFound,
      message: `Streaming ${SOURCE_LABELS[source]} matches.`,
    });
    results.push(result);
  }

  return { results, pagesScanned, resultsFound, discoveredLinks: links.length };
}

export async function* crawlBlockProneSource({
  request,
  signal,
  emitProgress,
  source,
}: SourceContext & { source: GenericSource }): AsyncGenerator<JobSearchResult> {
  let resultsFound = 0;
  let pagesScanned = 0;
  const seenListings = new Set<string>();
  const sourceConfig = GENERIC_SOURCE_CONFIGS[source];
  const maxPages = Math.max(1, Math.ceil(request.maxResultsPerSource / sourceConfig.pageSize));
  let directBlockedReason: string | undefined;

  emitProgress({
    type: "source-progress",
    source,
    status: "running",
    pagesScanned,
    resultsFound,
    message: "Attempting direct crawl.",
  });

  for (let page = 1; page <= maxPages; page += 1) {
    const directUrl = buildSourceSearchUrl(source, request, page);
    const { response: directResponse, blocked: directBlocked } = await fetchHtmlWithBlockedRetry(
      source,
      directUrl,
      signal,
    );
    if (directBlocked.blocked) {
      directBlockedReason = directBlocked.blockedReason;
      break;
    }

    const direct = await crawlLandingPage(
      source,
      request,
      directUrl,
      directResponse.body,
      signal,
      emitProgress,
      pagesScanned,
      resultsFound,
      seenListings,
    );
    pagesScanned = direct.pagesScanned;
    resultsFound = direct.resultsFound;
    for (const result of direct.results) {
      yield result;
    }

    if (resultsFound >= request.maxResultsPerSource || direct.discoveredLinks === 0) {
      break;
    }
  }

  if (resultsFound > 0) {
    emitProgress({
      type: "source-progress",
      source,
      status: "complete",
      pagesScanned,
      resultsFound,
      message: `${SOURCE_LABELS[source]} scan finished.`,
    });
    return;
  }

  emitProgress({
    type: "source-progress",
    source,
    status: "running",
    pagesScanned,
    resultsFound,
    message: directBlockedReason
      ? "Direct access was blocked, trying discovery fallback."
      : "Direct crawl came up short, trying discovery fallback.",
    blockedReason: directBlockedReason,
  });

  let fallbackUrls: string[] = [];
  try {
    fallbackUrls = await discoverFallbackUrls(source, request, signal);
  } catch (error) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error("Search aborted.");
    }
    throw error;
  }

  for (const fallbackUrl of fallbackUrls) {
    const { response: fallbackResponse, blocked: fallbackBlocked } = await fetchHtmlWithBlockedRetry(
      source,
      fallbackUrl,
      signal,
    );
    if (fallbackBlocked.blocked) {
      continue;
    }

    const fallback = await crawlLandingPage(
      source,
      request,
      fallbackUrl,
      fallbackResponse.body,
      signal,
      emitProgress,
      pagesScanned,
      resultsFound,
      seenListings,
    );
    pagesScanned = fallback.pagesScanned;
    resultsFound = fallback.resultsFound;
    for (const result of fallback.results) {
      yield result;
    }
    if (resultsFound >= request.maxResultsPerSource) break;
  }

  const completed = resultsFound > 0 || !directBlockedReason;
  emitProgress({
    type: "source-progress",
    source,
    status: completed ? "complete" : "blocked",
    pagesScanned,
    resultsFound,
    message: completed
      ? resultsFound > 0
        ? `${SOURCE_LABELS[source]} scan finished.`
        : `${SOURCE_LABELS[source]} scan finished without matches.`
      : `${SOURCE_LABELS[source]} remained unavailable after fallback.`,
    blockedReason: directBlockedReason,
  });
}
