// One small live call to the configured FreeRouter gateway. Prints the outcome only (never the key or request text).
// Run: JEV_ENABLED=true FREEROUTER_BASE_URL=... FREEROUTER_API_KEY=... npm run test:jev:live
import { decideChoice, isJevEnabled, readJevConfig } from "../src/lib/jev/client";

async function main() {
  if (!isJevEnabled()) {
    console.log("Jev is not configured (needs JEV_ENABLED=true, FREEROUTER_API_KEY and an https FREEROUTER_BASE_URL). Nothing was called.");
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
  console.log(JSON.stringify({ model: config.model, ms: Date.now() - started, result }, null, 2));
  process.exit(result.ok && result.answer.choice === "personal_declaration" ? 0 : 1);
}
void main();
