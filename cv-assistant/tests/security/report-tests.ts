import assert from "node:assert/strict";
import { describeFailure, reportFailure } from "../../src/lib/report";

const lines: string[] = [];
const real = console.error;
console.error = (line: string) => void lines.push(line);
const error = Object.assign(new Error("Casey Tester, 0400 000 000 could not be saved"), { code: 11000, status: "Casey Tester was here", cause: new TypeError("secret") });
reportFailure("document", error, { step: "design" });
console.error = real;

const line = JSON.parse(lines[0]);
assert.deepEqual([line.event, line.area, line.step, line.error, line.code, line.cause], ["failure", "document", "design", "Error", 11000, "TypeError"]);
assert.match(line.at, /report-tests\.ts:\d+$/);
assert.doesNotMatch(lines[0], /Casey|0400|secret/, "nothing a person wrote reaches the log");
assert.deepEqual(describeFailure("text a person wrote"), { error: "string" });
console.log("PASS a failure is logged with its kind and place, and without its message");
