// Runs TypeScript without rewriting newer syntax. The agent sends some functions to the employer's page as text, and a rewritten "?." would call a
// helper that does not exist there.
process.env.SUCRASE_OPTIONS = JSON.stringify({ disableESTransforms: true });
// eslint-disable-next-line @typescript-eslint/no-require-imports -- this file is loaded with "node -r"
require("sucrase/register/ts");
