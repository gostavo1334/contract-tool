import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, revokeActiveSession, SESSION_COOKIE_NAME } from "@/lib/auth";
import { extractClientMetadata, logSecurityEvent } from "@/lib/security";

export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (session) {
    await revokeActiveSession(session.username, session.sid);
    const meta = extractClientMetadata(req);
    await logSecurityEvent({
      eventType: "logout",
      username: session.username,
      displayName: session.displayName,
      role: session.role,
      branchCode: session.branchCode,
      meta,
    });
  }

  const res = NextResponse.json({ status: "ok" });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
