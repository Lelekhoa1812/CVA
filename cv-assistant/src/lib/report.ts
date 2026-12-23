// Motivation vs Logic:
// Motivation: the owner has to see that something is failing in production, and where, without anyone's CV or letter ending up in a log.
// Logic: every failure becomes one line of JSON that a log search can count. It holds the kind of error, its code and the line of our own code it
// came from. The message is left out, because it can quote what the person wrote.

type Fields = Record<string, string | number | boolean | null | undefined>;

/** The first line of our own code in the stack, such as "lib/documents/run.ts:210". */
function origin(error: Error): string | undefined {
  const line = error.stack?.split("\n").slice(1).find((item) => !/node_modules|node:|internal\//.test(item));
  return line?.match(/([\w[\]()./-]+:\d+):\d+\)?\s*$/)?.[1]?.split("/").slice(-4).join("/");
}

export function describeFailure(error: unknown): Fields {
  if (!(error instanceof Error)) return { error: typeof error };
  const { code, status, cause } = error as Error & { code?: unknown; status?: unknown };
  const plain = (value: unknown) => (typeof value === "number" || (typeof value === "string" && /^[\w-]{1,40}$/.test(value)) ? value : undefined);
  return { error: error.name, code: plain(code), status: plain(status), cause: cause instanceof Error ? cause.name : undefined, at: origin(error) };
}

export function reportFailure(area: string, error: unknown, fields: Fields = {}): void {
  console.error(JSON.stringify({ event: "failure", area, ...fields, ...describeFailure(error) }));
}

/** One line for each finished piece of long work, so its success rate and its time can be counted. */
export function reportOutcome(area: string, outcome: string, fields: Fields = {}): void {
  console.info(JSON.stringify({ event: "outcome", area, outcome, ...fields }));
}
