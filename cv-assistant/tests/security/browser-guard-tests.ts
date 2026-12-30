import assert from "node:assert/strict";
import { guardBrowserContext } from "../../src/lib/net/browser-guard";
import { runSuite } from "./harness";

// A fake browser context: records the route handler and the requests that were aborted or passed on.
function fakeContext() {
  const routes: Array<{ pattern: unknown; handler: (route: unknown) => unknown }> = [];
  return {
    routes,
    context: {
      route: async (pattern: unknown, handler: (route: unknown) => unknown) => { routes.push({ pattern, handler }); },
    },
  };
}

function fakeRoute(url: string) {
  const outcome: { aborted?: string; fellBack?: boolean } = {};
  return {
    outcome,
    route: {
      request: () => ({ url: () => url }),
      abort: async (code?: string) => { outcome.aborted = code ?? "failed"; },
      fallback: async () => { outcome.fellBack = true; },
    },
  };
}

async function requestFrom(context: ReturnType<typeof fakeContext>, url: string) {
  const { route, outcome } = fakeRoute(url);
  await context.routes[0].handler(route);
  return outcome;
}

const publicResolver = async () => ["93.184.216.34"];

runSuite("browser guard", [
  {
    name: "employer pages cannot reach loopback, private, link-local or metadata addresses",
    run: async () => {
      const fake = fakeContext();
      await guardBrowserContext(fake.context as never, { resolve: publicResolver });
      assert.equal(fake.routes.length, 1, "one context-wide route is registered");
      for (const url of [
        "http://127.0.0.1:8080/admin",
        "http://localhost/x",
        "http://10.0.0.5/",
        "http://192.168.1.1/",
        "http://169.254.169.254/latest/meta-data/iam/security-credentials/",
        "http://[::1]/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://printer.local/",
      ]) {
        const outcome = await requestFrom(fake, url);
        assert.equal(outcome.aborted, "blockedbyclient", url);
        assert.equal(outcome.fellBack, undefined, url);
      }
    },
  },
  {
    name: "a public name that resolves to a private address at request time is aborted",
    run: async () => {
      const answers = [["93.184.216.34"], ["169.254.169.254"]];
      const fake = fakeContext();
      await guardBrowserContext(fake.context as never, { resolve: async () => answers.shift() ?? ["169.254.169.254"] });
      const first = await requestFrom(fake, "https://apply.example.com/form");
      assert.equal(first.fellBack, true, "a public answer is allowed through");
      const second = await requestFrom(fake, "https://rebind.example.com/sub");
      assert.equal(second.aborted, "blockedbyclient", "a private answer on a later request is blocked");
    },
  },
  {
    name: "public employer requests and their redirects pass through",
    run: async () => {
      const fake = fakeContext();
      await guardBrowserContext(fake.context as never, { resolve: publicResolver });
      const outcome = await requestFrom(fake, "https://boards.example.com/apply?job=1");
      assert.equal(outcome.fellBack, true);
      assert.equal(outcome.aborted, undefined);
    },
  },
  {
    name: "local test fixtures keep working: with allowLocalUrls no route is registered",
    run: async () => {
      const fake = fakeContext();
      await guardBrowserContext(fake.context as never, { allowLocalUrls: true });
      assert.equal(fake.routes.length, 0);
    },
  },
]);
