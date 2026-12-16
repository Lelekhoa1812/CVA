// Motivation vs Logic:
// Motivation: a resume rewrite prompt says "do not invent metrics", but nothing checked it, so a model could add "reduced latency by 40%" to a
// bullet whose source never had a number, and the candidate could send that to an employer.
// Logic: after a rewrite, every figure in the output (percentages, currency, plain numbers of two or more digits, and years) must already
// appear in the source text. If any does not, the rewrite is rejected and the caller keeps the original wording.

function figures(text: string): string[] {
  const found = text.match(/[$£€]?\d[\d,]*(?:\.\d+)?\s?(?:%|k|m|bn|x)?/gi) || [];
  return found
    .map((value) => value.toLowerCase().replace(/[\s,$£€]/g, ''))
    .filter((value) => value.replace(/\D/g, '').length >= 2 || /[%kmx]$/.test(value) || /bn$/.test(value));
}

/** Figures that the rewrite contains and the source does not. Single digits with no unit (for example "2 teams" from "two teams") are ignored. */
export function inventedFigures(source: string, rewrite: string): string[] {
  const known = new Set(figures(source));
  const knownDigits = new Set([...known].map((value) => value.replace(/[^\d.]/g, '')));
  return [...new Set(figures(rewrite))].filter((value) => !known.has(value) && !knownDigits.has(value.replace(/[^\d.]/g, '')));
}

/** The rewrite when it adds no new figure; otherwise the original. */
export function keepOriginalIfFiguresInvented(source: string, rewrite: string): { text: string; invented: string[] } {
  const invented = inventedFigures(source, rewrite);
  return invented.length ? { text: source, invented } : { text: rewrite, invented };
}
