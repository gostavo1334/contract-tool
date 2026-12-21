import { NextResponse } from "next/server";
import { getSessionStatus, SESSION_COOKIE_NAME } from "@/lib/auth";

export async function GET() {
  const { user, reason } = await getSessionStatus();
  const res = NextResponse.json({ user, reason });
  if (!user && (reason === "replaced" || reason === "expired")) {
    res.cookies.set(SESSION_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
  }
  return res;
}
