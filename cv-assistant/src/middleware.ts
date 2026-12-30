import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { isCrossOriginMutation } from '@/lib/http/origin';
import { errorCodeFor } from "@/lib/http/error";

export function middleware(req: NextRequest) {
  try {
    const token = req.cookies.get('auth_token')?.value;
    const { pathname } = req.nextUrl;
    const basePath = req.nextUrl.basePath || "";
    const relativePath = pathname.startsWith(basePath) ? pathname.slice(basePath.length) || "/" : pathname;

    // Root Cause vs Logic:
    // Root Cause: deployments mounted under a scoped basePath hit this middleware with prefixed URLs,
    // so the unmatched hard-coded `/login`/`/api` checks redirected legitimate routes to NEXT’s 404.
    // Logic: strip the basePath before evaluating guards and reinstate it when issuing redirects.
    if (relativePath.startsWith('/login')) return NextResponse.next();
    // Signed-out pages for a forgotten password. Their API routes are public too; see route-auth-tests.ts.
    if (relativePath.startsWith('/forgot-password') || relativePath.startsWith('/reset-password')) return NextResponse.next();

    // API routes check their own auth; here only refuse a state-changing request that a browser says came from another site.
    if (relativePath.startsWith('/api')) {
      if (isCrossOriginMutation(req.method, req.headers.get('origin'), req.headers.get('host'), req.headers.get('x-forwarded-host'))) {
        return NextResponse.json({ error: 'Cross-site request refused', code: errorCodeFor(403) }, { status: 403 });
      }
      return NextResponse.next();
    }

    if (!token) {
      const url = req.nextUrl.clone();
      url.pathname = `${basePath}/login`;
      url.search = relativePath === '/' ? '' : `?${new URLSearchParams({ next: pathname + req.nextUrl.search })}`;
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  } catch {
    // A failed guard must not open a signed-in page or API.
    const { pathname } = req.nextUrl;
    const basePath = req.nextUrl.basePath || "";
    const relativePath = pathname.startsWith(basePath) ? pathname.slice(basePath.length) || "/" : pathname;
    if (relativePath.startsWith("/login")) return NextResponse.next();
    if (relativePath.startsWith("/api")) return NextResponse.json({ error: "Unauthorized", code: errorCodeFor(401) }, { status: 401 });
    const url = req.nextUrl.clone();
    url.pathname = `${basePath}/login`;
    url.search = "";
    return NextResponse.redirect(url);
  }
}

export const config = {
  // Exclude Next internals and static files (icons, fonts, sample PDFs) so they load on the login page too; the API guards itself
  matcher: ['/((?!_next/|\\.well-known/|favicon\\.|.*\\.(?:svg|png|jpe?g|gif|webp|ico|pdf|ttf|woff2?|txt|xml|json)$).*)'],
};


