// Next answers a method a route does not export with an empty 405. Each route exports this for the others, so the body has `error` and `code`.
import { NextResponse } from "next/server";
import { errorCodeFor } from "./error";

/** `allow` lists the methods the route does take, such as "GET, POST". */
export function notAllowed(allow: string) {
  return () => NextResponse.json({ error: "This address does not take that kind of request.", code: errorCodeFor(405) }, { status: 405, headers: { Allow: allow } });
}
