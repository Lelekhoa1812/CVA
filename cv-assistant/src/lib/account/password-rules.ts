// Motivation vs Logic:
// Motivation: registration and password reset must refuse the same passwords, or a reset could set one that sign-up would never have allowed.
// Logic: one function returns the first problem with a new password, or null. Its messages are the ones registration already showed.

export const MIN_PASSWORD_LENGTH = 8;

/** The reason a new password is refused, or null when it is acceptable. */
export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`;
  // bcrypt ignores everything after 72 bytes, so a longer password would silently weaken.
  if (Buffer.byteLength(password, "utf8") > 72) return "Password must be at most 72 bytes long";
  return null;
}
