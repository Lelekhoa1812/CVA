// Motivation vs Logic:
// Motivation: the application browser opens employer pages, and an employer page (or a redirect from it) can name any address. Without a guard
// the browser could be steered to a router, a database or a cloud metadata endpoint on the server's own network.
// Logic: one route on the browser context, so every page, popup and sub-request in it is checked. A request to a literal private address, or to a
// name that resolves to one at request time, is aborted. Local test fixtures opt out with allowLocalUrls and register no route.
// Limit: the browser resolves names itself. This check resolves the name just before the request, so a name that changes its answer between
// that lookup and the browser's own lookup is not fully closed. Pinning the browser's resolver needs a browser launch flag and is not done here.
import { assertPublicUrl, isPublicHttpUrl, type Resolver } from "./public-url";

type RouteLike = {
  request(): { url(): string };
  abort(errorCode?: string): unknown;
  fallback(): unknown;
};

type ContextLike = {
  route(pattern: string, handler: (route: RouteLike) => unknown): unknown;
};

export type BrowserGuardOptions = {
  /** Tests only: local fixture servers on loopback. When set, no route is registered. */
  allowLocalUrls?: boolean;
  resolve?: Resolver;
};

/** Blocks employer-page requests to private, loopback, link-local and metadata addresses. Returns true when the guard was registered. */
export async function guardBrowserContext(context: ContextLike, options: BrowserGuardOptions = {}): Promise<boolean> {
  if (options.allowLocalUrls) return false;
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    // Only web addresses are checked here. Other schemes the browser handles itself (data:, blob:) cannot reach the network by name.
    if (!/^https?:/i.test(url)) return route.fallback();
    if (!isPublicHttpUrl(url)) return route.abort("blockedbyclient");
    try {
      await assertPublicUrl(url, options.resolve);
    } catch {
      return route.abort("blockedbyclient");
    }
    return route.fallback();
  });
  return true;
}
