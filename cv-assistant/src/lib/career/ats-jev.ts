import { triageKeywordGaps, type ProfileDecisionOptions } from "@/lib/jev/profile-decisions";
import { redactionContextFromProfile } from "@/lib/jev/redact";
import { percentage } from "./utils";
import type { AtsValidationReport } from "./types";

/**
 * The plain text check cannot see that "k8s" and "Kubernetes", or "led a team" and "team leadership", are the same thing. When JEV_SEND_PROFILE is on,
 * Jev looks at the keywords the text check missed and the report drops those it is confident (0.8) are already covered or are not skills. A keyword
 * it is unsure about stays a gap. With Jev off the report is returned unchanged.
 */
export async function refineAtsReportWithJev(
  report: AtsValidationReport,
  resumeText: string,
  profile: Parameters<typeof redactionContextFromProfile>[0],
  options: ProfileDecisionOptions = {},
): Promise<AtsValidationReport> {
  if (!report.missingKeywords.length) return report;
  const verdicts = await triageKeywordGaps(report.missingKeywords, resumeText, { ...options, redaction: redactionContextFromProfile(profile) });
  if (!verdicts.size) return report;
  const total = report.supportedClaims + report.missingKeywords.length;
  const synonyms = [...verdicts.values()].filter((verdict) => verdict === "covered_by_synonym").length;
  const noise = [...verdicts.values()].filter((verdict) => verdict === "not_a_skill").length;
  const missingKeywords = report.missingKeywords.filter((keyword) => !verdicts.has(keyword));
  const denominator = Math.max(1, total - noise);
  const keywordCoverage = percentage(Math.min(denominator, report.supportedClaims + synonyms), denominator);
  const warnings = report.warnings.filter((warning) => warning !== "Keyword coverage is below the recommended ATS floor.");
  if (keywordCoverage < 55) warnings.push("Keyword coverage is below the recommended ATS floor.");
  return { ...report, supportedClaims: report.supportedClaims + synonyms, keywordCoverage, missingKeywords, warnings, passed: keywordCoverage >= 55 && report.unsupportedClaims === 0 };
}
