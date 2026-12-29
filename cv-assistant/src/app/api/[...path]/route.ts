import { NextResponse } from "next/server";
import { errorCodeFor } from "@/lib/http/error";

/** Any API address that does not exist answers in JSON, like the rest of the API, instead of the HTML not-found page. */
function notFound() {
  return NextResponse.json({ error: "Not found.", code: errorCodeFor(404) }, { status: 404 });
}

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
