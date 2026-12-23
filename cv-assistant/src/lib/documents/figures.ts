import { table } from "./table";
// Motivation vs Logic:
// Motivation: "200" and "two hundred" are the same fact, and "half" is 50%. Treating them as different throws honest wording away.
// Logic: every figure is read into one form, whether it is written in digits or words. A figure in a rewrite must be among those of its source.

const SMALL: Record<string, number> = table({
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
});
const SCALE: Record<string, number> = table({ dozen: 12, hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 });
const SHORT_SCALE: Record<string, number> = table({ k: 1e3, m: 1e6, mn: 1e6, b: 1e9, bn: 1e9 });
const TIMES: Record<string, number> = table({ twice: 2, double: 2, doubled: 2, doubling: 2, twofold: 2, triple: 3, tripled: 3, trebled: 3, threefold: 3, quadrupled: 4, fourfold: 4, tenfold: 10 });
const ORDINALS = ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const PARTS: Record<string, string[]> = table({ "1third": ["33%", "33.3%"], "2third": ["66%", "66.7%", "67%"], "1quarter": ["25%"], "3quarter": ["75%"] });
/** Sizes with no exact number. Each needs the same word in the source. */
const VAGUE = new Set(["dozens", "hundreds", "thousands", "millions", "billions"]);

/** `accepts`: any of these in the source supports it. `gives`: what it supports when it stands in the source. */
type Figure = { label: string; accepts: string[]; gives: string[]; claimed: boolean };
const figure = (label: string, accepts: string[], gives = accepts, claimed = true): Figure => ({ label, accepts, gives, claimed });
const tidy = (value: number) => Number(value.toPrecision(12));

/** Reads one number from position `at`: 14, 14k, 2 million, five hundred, twenty-five, two hundred and ten, two and a half. */
function readNumber(tokens: string[], at: number): { value: number; next: number; digits: boolean } | null {
  let total = 0;
  let current: number | null = null;
  let last = "";
  let i = at;
  for (; i < tokens.length; i += 1) {
    const token = tokens[i];
    const small = SMALL[token];
    if (/^\d/.test(token)) { if (last) break; current = Number(token); last = "digits"; }
    else if (small !== undefined) {
      if (current !== null && !(last === "tens" && small < 10) && last !== "hundred") break;
      current = (current ?? 0) + small;
      last = small >= 20 ? "tens" : "unit";
    } else if (SCALE[token] || (SHORT_SCALE[token] && last === "digits")) {
      if (current === null && last) break;
      const scaled: number = (current ?? 1) * (SCALE[token] ?? SHORT_SCALE[token]);
      if (token === "hundred" || token === "dozen") { current = scaled; last = token; } else { total += scaled; current = null; last = "scale"; }
    } else if (token === "and" && (last === "hundred" || (last === "scale" && !/^\d/.test(tokens[at]))) && SMALL[tokens[i + 1]] !== undefined) continue;
    else break;
  }
  if (!last) return null;
  let value = total + (current ?? 0);
  if (tokens.slice(i, i + 3).join(" ") === "and a half") { value += 0.5; i += 3; if (SCALE[tokens[i]]) { value *= SCALE[tokens[i]]; i += 1; } }
  return { value: tidy(value), next: i, digits: /^\d/.test(tokens[at]) };
}

function readFigures(text: string, joinSpaces: boolean): Figure[] {
  // "Unit 3B" is a code. "$3B" is an amount.
  let lower = text.replace(/(?<![$£€\d.,])\b(\d{1,3})([A-Z])\b(?! (?:users|people|revenue|customers))/g, (whole, digits: string, letter: string) => (letter === "B" ? `${digits} / ` : whole)).toLowerCase().replace(/(\d)[,\u00a0\u202f](?=\d{3}\b)/g, "$1");
  if (joinSpaces) lower = lower.replace(/\b\d{1,3}(?: \d{3})+\b/g, (value) => value.replace(/ /g, ""));
  // A digit inside a name (Next.js 15, H2, S3, C4, 3D) still counts: the source must contain it too.
  const tokens = [...lower.matchAll(/\d+(?:\.\d+)?|[a-z]+|[^\sa-z\d-]/g)].map((match) => match[0]);
  const found: Figure[] = [];
  for (let i = 0; i < tokens.length;) {
    const number = readNumber(tokens, i);
    if (number) {
      const { value, digits } = number;
      const after = tokens[number.next];
      const part = PARTS[`${value}${after?.replace(/s$/, "")}`];
      const percent = after === "%" || after === "percent" ? 1 : after === "per" && tokens[number.next + 1] === "cent" ? 2 : 0;
      const plain = String(value);
      if (part) found.push(figure(`${tokens[i]} ${after}`, part));
      else if (percent) found.push(figure(`${plain}%`, [`${plain}%`]));
      else if (after === "x" || after === "fold") found.push(figure(`${plain} ${after}`, [`x${plain}`], [`x${plain}`, plain]));
      else if (after === "times") found.push(figure(plain, [plain, `x${plain}`]));
      else if (digits && /^(st|nd|rd|th)$/.test(after ?? "")) found.push(figure(plain, [`#${plain}`], [`#${plain}`, plain]));
      // "35" may stand for "35%" in the source, never the other way round. A bare "one" is usually not a count.
      else found.push(figure(plain, [plain, `${plain}%`], [plain], digits || value !== 1));
      i = number.next + (part ? 1 : percent);
      continue;
    }
    const token = tokens[i];
    const [before, after] = [tokens[i - 1] ?? "", tokens[i + 1] ?? ""];
    const scaleAt = after === "a" ? i + 2 : i + 1;
    if (token === "half" && SCALE[tokens[scaleAt]]) { found.push(figure(`half a ${tokens[scaleAt]}`, [String(SCALE[tokens[scaleAt]] / 2)])); i = scaleAt; }
    else if (token === "half") found.push(figure(token, [/^(first|second|last|latter|other)$/.test(before) || /^(days?|hours?|hourly|years?|yearly|term|time|marathon|way|price)$/.test(after) ? "half" : "50%"]));
    else if (token === "halved" || token === "halving") found.push(figure(token, ["50%"]));
    else if (TIMES[token]) found.push(figure(token, [`x${TIMES[token]}`], undefined, token !== "double" && token !== "triple"));
    else if (VAGUE.has(token)) found.push(figure(token, [token]));
    else if ((token === "third" || token === "quarter") && before === "a" && (after === "of" || /^(by|about|over|nearly|almost|around)$/.test(tokens[i - 2] ?? ""))) found.push(figure(`a ${token}`, PARTS[`1${token}`]));
    else if (/^quarter(s|ly)?$/.test(token)) found.push(figure(token, ["quarter"], undefined, token !== "quarterly"));
    else if (ORDINALS.includes(token) && !/^part(y|ies)$/.test(after)) found.push(figure(token, [`#${ORDINALS.indexOf(token)}`], undefined, token === "third"));
    i += 1;
  }
  return found;
}

/** The figures in the rewrite that its source does not hold. */
export function inventedFigures(source: string, rewrite: string): string[] {
  // "5 200" may be one number or two, so the source supports both readings.
  const known = new Set([...readFigures(source, true), ...readFigures(source, false)].flatMap((item) => item.gives));
  return [...new Set(readFigures(rewrite, true).filter((item) => item.claimed && !item.accepts.some((key) => known.has(key))).map((item) => item.label))];
}
