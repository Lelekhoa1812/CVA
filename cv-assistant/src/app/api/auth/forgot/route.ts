import { after, type NextRequest } from "next/server";
import { handleForgotRequest } from "@/lib/account/password-reset";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Asks for a reset link by email. The answer is the same whatever the username; the lookup and the email run after it. */
export const POST = (req: NextRequest) => handleForgotRequest(req, after);

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
