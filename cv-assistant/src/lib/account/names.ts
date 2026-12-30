// Motivation vs Logic:
// Motivation: "Alex" and "alex" were two accounts, and the browser drafts were keyed on the lower-cased name, so they shared drafts.
// Logic: a new account is refused when its name matches an existing one ignoring case. Sign-in matches the exact name first; only when no account has
// that exact name does it fall back to a case-insensitive match, and only when exactly one account matches. A collation does the case folding, so the
// typed text is never built into a pattern.
import { UserModel } from "@/lib/models/User";

/** Compares names ignoring case, with no regular expression, so the typed text is never read as a pattern. */
export const NAME_COLLATION = { locale: "en", strength: 2 } as const;

/** The account whose name matches ignoring case, or null when none does. */
export function findAccountNamed(username: string) {
  return UserModel.findOne({ username: { $eq: username } }).collation(NAME_COLLATION);
}

/** The account to sign in to: the exact name, else the only account whose name matches ignoring case. Two or more such accounts match nothing. */
export async function findAccountForSignIn(username: string) {
  const exact = await UserModel.findOne({ username: { $eq: username } });
  if (exact) return exact;
  const matches = await UserModel.find({ username: { $eq: username } }).collation(NAME_COLLATION).limit(2);
  return matches.length === 1 ? matches[0] : null;
}
