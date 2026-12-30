/** Pages a person uses while signed out. Nothing on them may load account data or treat a refused request as an ended session. */
export function isSignedOutPage(path: string): boolean {
  return /\/(login|forgot-password|reset-password)\/?$/.test(path);
}
