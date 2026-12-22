import { NextResponse } from "next/server";

/** Any API address that does not exist answers in JSON, like the rest of the API, instead of the HTML not-found page. */
function notFound() {
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}

export { notFound as GET, notFound as POST, notFound as PUT, notFound as PATCH, notFound as DELETE };
