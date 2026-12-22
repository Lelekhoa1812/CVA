import type { AtsValidationReport, ResumeDraft } from "./types";
import { cleanText, percentage, tokenize } from "./utils";

const REQUIRED_SECTIONS = ["summary", "competencies", "experiences", "projects", "education", "skills"] as const;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A keyword counts when it appears in the draft as a whole word or phrase. The old check looked the keyword up in a set of single
 * tokens, so a phrase such as "machine learning" or a short term such as "C" could never match and coverage was understated.
 */
export function keywordInText(keyword: string, lowerBody: string, tokens?: Set<string>): boolean {
  const key = keyword.trim().toLowerCase();
  if (!key) return false;
  if (tokens?.has(key)) return true;
  return new RegExp(`(^|[^a-z0-9+#])${escapeRegExp(key)}($|[^a-z0-9+#])`).test(lowerBody);
}

/** Skills whose names are also ordinary words or letters. */
const AMBIGUOUS = new Set(["go", "r", "c", "d", "swift", "excel", "rest", "rust", "dart", "ruby", "spring", "express", "flask", "julia", "scratch", "word", "access", "outlook", "teams", "slack", "notion", "chef", "puppet", "salt", "spark", "storm", "crystal", "elm", "make", "ray", "helm", "vault", "consul", "less", "sass", "node", "bash", "nest", "next", "sage", "pascal", "basic", "apex", "scheme", "dash", "beam", "hive", "pig"]);

/**
 * As keywordInText, but on text that kept its capitals. "Go above and beyond", "R&D" and "a swift response" are not the skills Go, R and Swift: such a
 * name counts when it is an item of a list, or is written with its own capitals away from the start of a sentence.
 */
export function skillInText(term: string, text: string): boolean {
  const key = term.trim();
  if (!AMBIGUOUS.has(key.toLowerCase())) return keywordInText(key, text.toLowerCase());
  const word = escapeRegExp(key);
  const listed = new RegExp(`(?:^|[,;|/(\\n\u2022:]|\\b(?:and|or|ms|microsoft)\\b)[ \\t]*${word}[ \\t]*(?=$|[,;|/)\\n]|(?:and|or)\\b|\\.(?:\\s|$))`, "im");
  if (listed.test(text)) return true;
  const named = new RegExp(`(?<=[\\p{L}\\d,;:)(/][ \\t]*)(?<![\\p{L}\\d+#&.-])${escapeRegExp(key.length > 1 && key === key.toLowerCase() ? key[0].toUpperCase() + key.slice(1) : key)}(?![\\p{L}\\d+#&-])`, "u");
  return named.test(text);
}

export function validateResumeDraft(
  draft: ResumeDraft,
  options: { keywords: string[]; pageBudget?: number },
): AtsValidationReport {
  const warnings: string[] = [];
  const body = cleanText(JSON.stringify(draft));
  const draftTokens = new Set(tokenize(body));
  const keywords = [...new Set(options.keywords.map((keyword) => cleanText(keyword).toLowerCase()).filter(Boolean))];
  const lowerBody = body.toLowerCase();
  const coveredKeywords = keywords.filter((keyword) => keywordInText(keyword, lowerBody, draftTokens));
  const unsupportedClaims = /placeholder|tbd|lorem ipsum|<metric>/i.test(body) ? 1 : 0;

  for (const section of REQUIRED_SECTIONS) {
    const value = draft[section];
    if (
      value === undefined ||
      value === null ||
      (typeof value === "string" && !cleanText(value)) ||
      (Array.isArray(value) && value.length === 0)
    ) {
      warnings.push(`The ${section} section is empty, which weakens ATS completeness.`);
    }
  }

  const keywordCoverage = keywords.length ? percentage(coveredKeywords.length, keywords.length) : 100;
  if (keywordCoverage < 55) {
    warnings.push("Keyword coverage is below the recommended ATS floor.");
  }

  const roughPageEstimate = Math.ceil(body.length / 3200) || 1;
  if ((options.pageBudget || 2) < roughPageEstimate) {
    warnings.push("The draft likely exceeds the intended page budget.");
  }

  if (unsupportedClaims > 0) {
    warnings.push("The draft still contains placeholder or unsupported claim markers.");
  }

  return {
    supportedClaims: Math.max(0, coveredKeywords.length),
    unsupportedClaims,
    keywordCoverage,
    missingKeywords: keywords.filter((keyword) => !keywordInText(keyword, lowerBody, draftTokens)),
    warnings,
    passed: keywordCoverage >= 55 && unsupportedClaims === 0,
  };
}
