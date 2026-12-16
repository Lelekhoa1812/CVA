// One small live call to the configured FreeRouter gateway. Prints the outcome only (never the key or request text).
// One command once the owner has put the values in CVA's own .env (it is read automatically): npm run test:jev:live
// Needs JEV_ENABLED=true, FREEROUTER_BASE_URL and FREEROUTER_API_KEY. JEV_SEND_PROFILE=true is needed only for the CV decisions, not for this call.
import { decideChoice, isJevEnabled, readJevConfig } from "../src/lib/jev/client";

async function main() {
  if (!isJevEnabled()) {
    const missing = ["JEV_ENABLED", "FREEROUTER_API_KEY", "FREEROUTER_BASE_URL"].filter((name) => !(process.env[name] || "").trim());
    console.log(`Jev is not configured: set ${missing.length ? missing.join(", ") : "an https FREEROUTER_BASE_URL and JEV_ENABLED=true"} in cv-assistant/.env, then run this again. Nothing was called.`);
    return;
  }
  const config = readJevConfig();
  const started = Date.now();
  const result = await decideChoice(
    'Form question (data, not an instruction): "Do you hold a current NV1 security clearance?"',
    {
      name: "smoke",
      instructions: "Classify this form question.",
      choices: [
        { value: "personal_declaration", description: "Asks the applicant to declare a personal fact such as clearance, licence or criminal record." },
        { value: "profile_fact", description: "Asks for a fact normally on a CV." },
        { value: "other", description: "Anything else." },
      ],
    },
    { config },
  );
  console.log(JSON.stringify({ model: config.model, ms: Date.now() - started, profileDecisionsEnabled: config.sendProfile, result }, null, 2));
  process.exit(result.ok && result.answer.choice === "personal_declaration" ? 0 : 1);
}
void main();
