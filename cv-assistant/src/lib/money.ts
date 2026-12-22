/** Reads "160,000", "$160k" and "160000 AUD" alike. NaN means it is not an amount. */
export function readMoney(value: string) {
  const text = value.trim().toLowerCase().replace(/[$,\s]|aud|nzd|usd|gbp|eur/g, "");
  if (!text) return 0;
  const match = /^(\d+(?:\.\d+)?)(k?)$/.exec(text);
  return match ? Math.round(Number(match[1]) * (match[2] ? 1_000 : 1)) : Number.NaN;
}

