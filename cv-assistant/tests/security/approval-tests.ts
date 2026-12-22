import assert from "node:assert/strict";
import { autoApprovalBlockers } from "../../src/lib/auto-apply/approval";
import { keywordInText, validateResumeDraft } from "../../src/lib/career/ats";
import { inventedFigures, keepOriginalIfInvented } from "../../src/lib/resume/grounding";
import { runSuite } from "./harness";

const answer = (over: Record<string, unknown>) => ({ questionId: "q", fieldName: "q", label: "How many years of Python?", type: "text", required: true, options: [], category: "other", value: "5", source: "ai", confidence: 0.95, needsInput: false, ...over });

runSuite("auto-approve guard", [
  {
    name: "a confident model answer to an ordinary question does not block auto-approval",
    run: () => assert.deepEqual(autoApprovalBlockers({ answers: [answer({})], coverLetterText: "x" }), []),
  },
  {
    name: "a confident model answer to a personal declaration always blocks, whatever confidence it reports",
    run: () => {
      const reasons = autoApprovalBlockers({ answers: [answer({ label: "Do you hold a current NV1 security clearance?", value: "Yes", confidence: 0.99 })], coverLetterText: "x" });
      assert.equal(reasons.length, 1);
      assert.match(reasons[0], /personal questions/);
    },
  },
  {
    name: "a model answer in a sensitive category (work rights) blocks; a user-supplied one does not",
    run: () => {
      assert.equal(autoApprovalBlockers({ answers: [answer({ category: "work_rights", label: "Work rights?", value: "Citizen" })], coverLetterText: "x" }).length, 1);
      assert.equal(autoApprovalBlockers({ answers: [answer({ category: "work_rights", label: "Work rights?", value: "Citizen", source: "user" })], coverLetterText: "x" }).length, 0);
    },
  },
  {
    name: "ATS keyword check matches phrases and short terms as whole words, and not substrings",
    run: () => {
      const body = "built machine learning pipelines in c++ and c with node.js and react";
      assert.equal(keywordInText("machine learning", body), true);
      assert.equal(keywordInText("c++", body), true);
      assert.equal(keywordInText("c", body), true);
      assert.equal(keywordInText("node.js", body), true);
      assert.equal(keywordInText("java", "javascript developer"), false);
      assert.equal(keywordInText("learning machine", body), false);
      const report = validateResumeDraft(
        { summary: "Machine learning engineer", competencies: ["Python"], experiences: ["x"], projects: ["y"], education: ["z"], skills: ["Python"] } as never,
        { keywords: ["machine learning", "python", "kubernetes"] },
      );
      assert.deepEqual(report.missingKeywords, ["kubernetes"]);
    },
  },
  {
    name: "a rewrite that adds a number the source never had is rejected; one that reuses source figures is kept",
    run: () => {
      const source = "Built the billing API serving 12,000 users; cut report time from 3 hours to 20 minutes in 2022.";
      assert.deepEqual(inventedFigures(source, "- Built the billing API for 12,000 users in 2022"), []);
      assert.deepEqual(inventedFigures(source, "- Cut latency by 40% for 12000 users"), ["40%"]);
      assert.deepEqual(inventedFigures("Led two teams", "- Led 2 teams"), []);
      assert.equal(keepOriginalIfInvented("- Helped with the move", "- Led the move").text, "- Helped with the move");
      assert.equal(keepOriginalIfInvented("- Kept the rosters", "- Managed the rosters", "Office Manager").text, "- Managed the rosters");
      const kept = keepOriginalIfInvented(source, "- Grew revenue 3x and saved $2m");
      assert.equal(kept.text, source);
      assert.ok(kept.invented.length >= 1);
    },
  },
]);
