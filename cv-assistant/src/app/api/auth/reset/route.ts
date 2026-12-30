import { type NextRequest } from "next/server";
import { handleResetRequest } from "@/lib/account/password-reset";
import { notAllowed } from "@/lib/http/method";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sets a new password from a reset link. Signs every device out, and does not sign anyone in. */
export const POST = (req: NextRequest) => handleResetRequest(req);

export const GET = notAllowed("POST");
export const PUT = notAllowed("POST");
export const PATCH = notAllowed("POST");
export const DELETE = notAllowed("POST");
