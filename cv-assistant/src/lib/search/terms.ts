/** Word matching for titles and place names. Client-safe: no server imports, so the search page can use it. */
const collapse = (value: string) => value.replace(/\s+/g, " ").trim();

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Terms as people write them in a title: "Java", "C++", "C#", ".NET", "Node.js". A dot or symbol inside a term stays
 * part of it, so "Node.js" is one term and "engineer." is "engineer".
 */
export function titleTerms(value: string): string[] {
  return collapse(value).toLowerCase().match(/\.[a-z]+|[a-z0-9]+(?:[.+#]+[a-z0-9]+)*[+#]*/g) ?? [];
}

/** A term is found only as whole words, so "java" is not in "javascript". A plural ending ("developers") still counts. */
export function containsTerm(haystack: string, term: string): boolean {
  if (!term) return false;
  const boundary = /^[a-z0-9]/.test(term) ? "(?<![a-z0-9])" : "";
  return new RegExp(`${boundary}${escapeRegExp(term)}(?:e?s)?(?![a-z0-9+#])`).test(haystack);
}

/** A phrase is found only as whole words, so "sa" is not in "saas" and "nt" is not in "kent". */
export function hasWholeWord(text: string, phrase: string): boolean {
  return new RegExp(`(?<![a-z0-9])${escapeRegExp(phrase)}(?![a-z0-9])`, "i").test(text);
}

