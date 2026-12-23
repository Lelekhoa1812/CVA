import { table } from "./table";
// Well-known tools and qualifications. A capital letter shows most names, but "administered kubernetes" and "Python scripts written" need a list.
// The lists only decide what is looked for. Whether it may be printed always depends on the person's own text.

const list = (words: string) => new Set(words.split(/\s+/));

/** Tools, products and languages that are not everyday words, so they count in lower case and at the start of a sentence too. */
export const TOOLS = list(`kubernetes k8s docker terraform ansible jenkins helm openshift linux ubuntu bash powershell aws gcp azure ec2 lambda cloudformation heroku vercel netlify cloudflare
javascript js typescript ts python java golang kotlin scala php perl matlab sql nosql html css sass graphql c# c++ f# .net dotnet nodejs nextjs vue vuejs angularjs jquery django laravel symfony fastapi rubyonrails
postgres postgresql mysql sqlite mongodb mongo redis cassandra dynamodb elasticsearch opensearch snowflake bigquery databricks redshift hadoop kafka rabbitmq airflow dbt pandas numpy pytorch tensorflow scikitlearn spss stata
powerbi tableau looker googleanalytics googleads qlik salesforce hubspot zendesk servicenow workday netsuite quickbooks xero myob sharepoint powerpoint powerapps powerautomate jira confluence trello asana github gitlab bitbucket git
figma photoshop illustrator indesign aftereffects lightroom coreldraw canva sketchup autocad revit solidworks catia archicad procore bluebeam primavera wordpress shopify magento squarespace wix mailchimp hootsuite
datadog grafana prometheus splunk sentry pagerduty selenium cypress playwright pytest junit cerner genie medtech titanium ros2 arduino plc scada
google microsoft facebook netflix deloitte accenture kpmg pwc`);
/** Tools that are also everyday words. Only a capital letter shows them. */
export const EVERYDAY_TOOLS = list("excel react go rust swift ruby spark oracle sage sap angular unity blender julia");
/** The same, for words that often start an ordinary sentence. There they are not looked for. */
export const COMMON_WORD_TOOLS = list("word access teams slack express spring flask outlook notion shell sketch premiere segment chef puppet epic hive next maven gradle swagger postman");

/** Two ways to write one name. */
export const SAME_NAME = [["javascript", "js"], ["typescript", "ts"], ["postgresql", "postgres"], ["mongodb", "mongo"], ["kubernetes", "k8s"], ["golang", "go"], ["net", "dotnet", ".net"], ["nodejs", "node"], ["nextjs", "next"], ["vuejs", "vue"], ["reactjs", "react"]];
/** Knowing the first shows the second. */
export const IMPLIES: Array<[RegExp, string]> = [[/^(?!nosql$).*sql$/, "sql"], [/^git(hub|lab)$/, "git"], [/^aws$/, "amazon"]];
/** A maker's name may be added in front of its own product. */
export const MAKERS: Record<string, Set<string>> = table({
  microsoft: list("excel word powerpoint outlook teams azure sharepoint power powerbi access office dynamics sql project visio"), adobe: list("photoshop illustrator indesign premiere after acrobat lightroom creative"),
  google: list("analytics ads sheets docs cloud bigquery drive"), apache: list("kafka spark airflow hadoop cassandra"), amazon: list("aws web ec2 s3 redshift dynamodb lambda"),
});

/** Qualifications and checks, each with the words that show the person has it. */
export const QUALIFICATIONS: Array<[RegExp, RegExp]> = [
  [/\b(?:cpa|certified practi[sc]ing accountant)\b/i, /\bcpa\b|certified practi[sc]ing accountant/i],
  [/\bchartered accountant\b/i, /\bchartered accountant|\bCA\b/i],
  [/\b(?:registered nurse|ahpra)\b/i, /\bregistered nurse|\bRN\b|\bahpra\b/i],
  [/\b(?:pmp|prince2|cissp|cfa|acca|cima)\b/i, /\b(?:pmp|prince2|cissp|cfa|acca|cima)\b/i],
  [/\b(?:phd|doctorate)\b/i, /\bph\.?d\b|\bdoctor/i],
  [/\bmaster['’]?s (?:degree|in|of)\b|\bmaster of [A-Za-z]|\bmba\b/i, /\bmasters?\b|\bmaster['’]s\b|\bmba\b|\bm\.?(?:sc|eng|a|com|ed|phil)\b/i],
  [/\bbachelor/i, /\bbachelor|\bb\.?(?:sc|eng|a|com|ed|n|cs|it)\b|\bhonours\b/i],
  [/\bdiploma\b/i, /\bdiploma\b/i],
  [/\b(?:graduate|postgraduate) certificate\b/i, /\bgrad(?:uate|\.)? cert|\bpostgrad(?:uate)? cert/i],
  [/\bcertificate (?:i{1,3}|iv|[1-4])\b/i, /\bcert(?:ificate|\.)? (?:i{1,3}|iv|[1-4])\b/i],
  [/\bfirst[- ]aid\b/i, /\bfirst[- ]aid\b/i], [/\bwhite card\b/i, /\bwhite card\b/i], [/\bblue card\b/i, /\bblue card\b/i],
  [/\bworking with children\b/i, /\bworking with children\b|\bwwcc?\b/i], [/\b(?:national )?police (?:check|clearance)\b/i, /\bpolice (?:check|clearance)\b/i],
  [/\bsecurity clearance\b/i, /\bclearance\b/i], [/\bforklift (?:licen[cs]e|ticket)\b/i, /\bforklift\b/i], [/\bdriver['’]?s? licen[cs]e\b/i, /\blicen[cs]e\b/i],
];
export function inventedQualifications(source: string, text: string): string[] {
  return QUALIFICATIONS.flatMap(([claim, shown]) => { const found = text.match(claim)?.[0]; return found && !shown.test(source) ? [found] : []; });
}
