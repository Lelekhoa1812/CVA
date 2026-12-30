import assert from "node:assert/strict";
import { periodText } from "@/lib/period";

assert.equal(periodText("Jan 2022", ""), "Jan 2022 - Present");
assert.equal(periodText("Jan 2022", "Mar 2023"), "Jan 2022 - Mar 2023");
assert.equal(periodText("", "Mar 2023"), "Mar 2023");
assert.equal(periodText(undefined, undefined), "");
assert.equal(periodText(" Jan 2022 ", "  "), "Jan 2022 - Present");
console.log("Period tests passed (5)");
