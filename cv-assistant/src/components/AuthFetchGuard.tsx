"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { buildApiUrl } from "@/lib/api";

// Motivation vs Logic:
// Motivation: the middleware only checks that an auth cookie exists, so an expired or invalid token loaded the page and then every request
// failed with a generic error (and auto-apply kept polling a 401).
// Logic: wrap window.fetch once. A 401 from this app's own /api (other than the sign-in calls) sends the user to the login page.
export default function AuthFetchGuard() {
  const pathname = usePathname();
  useEffect(() => {
    const original = window.fetch;
    const apiPrefix = buildApiUrl("/api/");
    const authPrefix = buildApiUrl("/api/auth/");
    let redirecting = false;
    window.fetch = async (...args: Parameters<typeof fetch>) => {
      const response = await original(...args);
      try {
        const input = args[0];
        const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        const path = new URL(raw, window.location.origin).pathname;
        if (response.status === 401 && path.startsWith(apiPrefix) && !path.startsWith(authPrefix) && !redirecting && !window.location.pathname.endsWith("/login")) {
          redirecting = true;
          window.location.replace(buildApiUrl("/login"));
        }
      } catch {
        // A URL that cannot be parsed is left to the caller.
      }
      return response;
    };
    return () => {
      window.fetch = original;
    };
  }, [pathname]);
  return null;
}
