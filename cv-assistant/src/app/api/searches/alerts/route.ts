import { NextResponse, type NextRequest } from "next/server";
import { withSession } from "@/lib/http/route";
import { openedApp } from "@/lib/search/alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How many new jobs are waiting. The app asks when it is opened, which also keeps this person's alerts from pausing. */
export const GET = (req: NextRequest) => withSession(req, async (auth) => NextResponse.json({ count: await openedApp(auth.userId) }));
