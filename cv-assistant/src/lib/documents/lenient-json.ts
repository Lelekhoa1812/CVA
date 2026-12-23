// Motivation vs Logic:
// Motivation: models often leave out one closing bracket, or write a second "text" into the same object. JSON.parse refuses the first, which
// looked like an outage, and silently keeps only the last text of the second, which lost paragraphs of a letter.
// Logic: a small reader that closes what was clearly meant to be closed and splits an object where a key starts again. A reply that stops
// halfway is still refused, because nobody could say what is missing.

export function readLenientJson(input: string): unknown {
  let at = Math.max(0, input.search(/[{[]/));
  // Between values only, so "//" inside a string is never taken for a comment.
  const space = () => { for (;;) { while (/[\s,]/.test(input[at] ?? "")) at += 1; if (!input.startsWith("//", at)) return; while (at < input.length && input[at] !== "\n") at += 1; } };
  const ended = (depth: number) => { if (at < input.length) return false; if (depth > 1) throw new SyntaxError("The reply stops halfway"); return true; };

  const text = (): string => {
    let raw = "";
    for (at += 1; at < input.length && input[at] !== '"'; at += 1) {
      if (input[at] === "\\") { raw += input[at] + (input[at + 1] ?? ""); at += 1; } else raw += input[at] === "\n" ? "\\n" : input[at] === "\t" ? " " : input[at] === "\r" ? "" : input[at];
    }
    if (at >= input.length) throw new SyntaxError("The reply stops halfway");
    at += 1;
    return JSON.parse(`"${raw}"`) as string;
  };

  /** More than one object when a key starts again. */
  const object = (depth: number): Array<Record<string, unknown>> => {
    const found: Array<Record<string, unknown>> = [{}];
    at += 1;
    let last: unknown;
    for (;;) {
      space();
      if (ended(depth)) return found;
      if (input[at] === "}") { at += 1; return found; }
      // An object where a key belongs: the list before it was closed too soon.
      if (input[at] === "{" && Array.isArray(last)) { last.push(...object(depth + 1)); space(); if (input[at] === "]") at += 1; continue; }
      // The bracket belongs to the list around this object, whose own brace is missing.
      if (input[at] === "]") return found;
      if (input[at] !== '"') throw new SyntaxError(`Unexpected ${input[at]} at ${at}`);
      const key = text();
      space();
      if (input[at] !== ":") throw new SyntaxError(`No value for ${key}`);
      at += 1;
      const read = value(depth + 1);
      last = read;
      if (Object.hasOwn(found[found.length - 1], key)) found.push({});
      Object.defineProperty(found[found.length - 1], key, { value: read, enumerable: true, configurable: true, writable: true });
    }
  };

  const array = (depth: number): unknown[] => {
    const list: unknown[] = [];
    at += 1;
    for (;;) {
      space();
      if (ended(depth)) return list;
      if (input[at] === "]") { at += 1; return list; }
      if (input[at] === "}" || input[at] === ":") return list;
      if (input[at] === "{") list.push(...object(depth + 1)); else list.push(value(depth + 1));
    }
  };

  const value = (depth: number): unknown => {
    space();
    if (input[at] === "{") { const all = object(depth); return all.length > 1 ? Object.assign({}, ...all) : all[0]; }
    if (input[at] === "[") return array(depth);
    if (input[at] === '"') return text();
    const word = input.slice(at).match(/^[^\s,\]}]+/)?.[0];
    if (!word) throw new SyntaxError("A value is missing");
    at += word.length;
    // A number followed by a stray quote, as in "size":10".
    return JSON.parse(word.replace(/^(-?\d+(?:\.\d+)?)"$/, "$1"));
  };
  return value(0);
}
