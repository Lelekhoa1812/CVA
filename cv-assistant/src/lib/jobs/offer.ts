// Motivation vs Logic:
// Motivation: two offers are rarely quoted the same way: one includes super and another does not, and leave and hours differ.
// Logic: each is turned into the same figures before tax. Nothing here estimates tax or says which offer to take.

/** The compulsory employer rate from July 2025. A person can change it for their own offer. */
export const SUPER_RATE = 12;
const WORK_DAYS = 260;

export type Offer = { salary: number; includesSuper: boolean; superRate: number; bonus: number; extras: number; leaveDays: number; hours: number; note: string };
export const EMPTY_OFFER: Offer = { salary: 0, includesSuper: false, superRate: SUPER_RATE, bonus: 0, extras: 0, leaveDays: 20, hours: 38, note: "" };

/** What the super box means. Blank is the compulsory rate, not 0%, and a typed 0 stays 0. Null means the text is not a rate from 0 to 40. */
export function superRateFromText(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return SUPER_RATE;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 && value <= 40 ? value : null;
}

export type OfferFigures ={ base: number; superPaid: number; total: number; perHour: number | null };
export function figures(offer: Offer): OfferFigures {
  const rate = offer.superRate / 100;
  const base = offer.includesSuper ? offer.salary / (1 + rate) : offer.salary;
  const superPaid = base * rate;
  const worked = (offer.hours / 5) * (WORK_DAYS - offer.leaveDays);
  return { base: Math.round(base), superPaid: Math.round(superPaid), total: Math.round(base + superPaid + offer.bonus + offer.extras), perHour: base && worked > 0 ? Math.round((base / worked) * 100) / 100 : null };
}

export const money = (value: number) => `$${Math.round(value).toLocaleString("en-AU")}`;

/** Where the base salary sits against the range in Settings. */
export function againstTarget(base: number, min: number, max: number): string {
  if (!base || (!min && !max)) return "";
  if (min && base < min) return `${money(min - base)} below the bottom of your range`;
  if (max && base > max) return `${money(base - max)} above the top of your range`;
  return "Within your range";
}
