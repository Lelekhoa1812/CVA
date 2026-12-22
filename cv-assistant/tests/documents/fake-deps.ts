import { liveDeps, type ModelRequest } from "../../src/lib/documents/agent";
import { renderDesigned } from "../../src/lib/documents/render";
import { renderBasic } from "../../src/lib/documents/basic-pdf";
import type { advanceRun } from "../../src/lib/documents/run";

type Deps = NonNullable<Parameters<typeof advanceRun>[1]>;
type Reply = string | object | Error | ((request: ModelRequest) => string | object | Promise<string | object>);

/** Stands in for the models: one answer per question, or a function of the request. Rendering stays real unless replaced. */
export function fakeDeps(replies: Partial<Record<ModelRequest["purpose"], Reply>> = {}, extra: Partial<Deps> = {}) {
  const calls: ModelRequest["purpose"][] = [];
  const deps: Deps = {
    ...liveDeps,
    async complete(request) {
      calls.push(request.purpose);
      let reply = replies[request.purpose];
      if (typeof reply === "function") reply = await reply(request);
      if (reply === undefined || reply instanceof Error) throw reply ?? new Error(`No answer for ${request.purpose}`);
      return typeof reply === "string" ? reply : JSON.stringify(reply);
    },
    async checkClaims() { calls.push("content"); return null; },
    render: renderDesigned, basic: renderBasic, ...extra,
  };
  return { deps, calls };
}
export const STYLE_BRIEF = { intent: "style", styleRequest: "make it warmer" };
export const GOOD_REVIEW = { briefMatch: 2, issues: [] };
