import { after, NextRequest, NextResponse } from "next/server";
import {
  getOrInitAuthUsers,
  verifyPassword,
  signSession,
  resolveUserBranch,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
} from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  extractClientMetadata,
  logSecurityEvent,
  recordLoginFailure,
  sendSecurityAlert,
} from "@/lib/security";

export async function POST(req: NextRequest) {
  const meta = extractClientMetadata(req);

  try {
    const body = await req.json();
    const usernameInput = (body.username || "").trim();
    const password = String(body.password || "");

    if (!usernameInput || !password) {
      return NextResponse.json(
        { detail: "សូមបញ្ចូលឈ្មោះអ្នកប្រើប្រាស់ និង ពាក្យសម្ងាត់។" },
        { status: 400 }
      );
    }

    // 1. Check Upstash Redis rate limit before verifying password
    const rateLimit = await checkLoginRateLimit(meta.ipAddress, usernameInput);
    if (!rateLimit.allowed) {
      const waitMin = Math.max(1, Math.ceil(rateLimit.retryAfterSec / 60));
      await logSecurityEvent({
        eventType: "login_blocked",
        username: usernameInput,
        meta,
        reason: rateLimit.reason || "Rate limited",
      });

      after(async () => {
        await sendSecurityAlert({
          eventType: "login_blocked",
          username: usernameInput,
          meta,
          reason: rateLimit.reason || "Rate limited",
        });
      });

      return NextResponse.json(
        {
          detail: `អ្នកបានព្យាយាមចូលខុសច្រើនដងពេក។ សូមរង់ចាំ ${waitMin} នាទី ហើយព្យាយាមម្តងទៀត។ (Too many failed attempts — try again in ${waitMin} min)`,
          retryAfterSec: rateLimit.retryAfterSec,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSec),
          },
        }
      );
    }

    const users = await getOrInitAuthUsers();
    const matched = users.find(
      (u) => u.username.toLowerCase() === usernameInput.toLowerCase()
    );

    let sessionPayload: {
      username: string;
      displayName: string;
      role: "admin" | "staff";
      branchCode?: string | null;
    } | null = null;

    if (matched && verifyPassword(password, matched.passwordHash)) {
      const branchCode = await resolveUserBranch(matched);
      sessionPayload = {
        username: matched.username,
        displayName: matched.displayName || matched.username,
        role: matched.role || "admin",
        branchCode,
      };
    } else if (usernameInput.includes("@")) {
      // Fallback: also allow Supabase Auth email/password accounts if configured
      const { data, error } = await supabase.auth.signInWithPassword({
        email: usernameInput,
        password,
      });
      if (!error && data.user) {
        sessionPayload = {
          username: data.user.email || usernameInput,
          displayName: data.user.user_metadata?.full_name || data.user.email || usernameInput,
          role: "admin",
          branchCode: null,
        };
      }
    }

    // 2. Handle failed login
    if (!sessionPayload) {
      const failStats = await recordLoginFailure(meta.ipAddress, usernameInput);
      const reason = matched
        ? `Invalid password (attempt ${failStats.userAttempts})`
        : `Unknown username (attempt ${failStats.userAttempts})`;

      await logSecurityEvent({
        eventType: "login_failed",
        username: usernameInput,
        role: matched?.role || "",
        branchCode: matched?.branchCode || null,
        meta,
        reason,
      });

      after(async () => {
        await sendSecurityAlert({
          eventType: "login_failed",
          username: usernameInput,
          role: matched?.role,
          branchCode: matched?.branchCode,
          meta,
          reason,
        });
      });

      const remainingNote =
        failStats.remainingAttempts > 0
          ? ` (នៅសល់ ${failStats.remainingAttempts} ដងទៀត)`
          : " (គណនីត្រូវបានផ្អាកបណ្តោះអាសន្ន ១៥ នាទី)";

      return NextResponse.json(
        {
          detail: `ឈ្មោះអ្នកប្រើប្រាស់ ឬ ពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។${remainingNote}`,
          remainingAttempts: failStats.remainingAttempts,
        },
        { status: 401 }
      );
    }

    // 3. Handle successful login
    await clearLoginFailures(meta.ipAddress, usernameInput);
    const { isNewIp } = await logSecurityEvent({
      eventType: "login_success",
      username: sessionPayload.username,
      displayName: sessionPayload.displayName,
      role: sessionPayload.role,
      branchCode: sessionPayload.branchCode,
      meta,
      reason: isNewIpHintText(meta),
    });

    after(async () => {
      await sendSecurityAlert({
        eventType: "login_success",
        username: sessionPayload.username,
        role: sessionPayload.role,
        branchCode: sessionPayload.branchCode,
        meta,
        isNewIp,
      });
    });

    const token = signSession(sessionPayload);
    const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
    const res = NextResponse.json({
      status: "ok",
      user: {
        ...sessionPayload,
        exp,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: process.env.NODE_ENV === "production",
      maxAge: SESSION_MAX_AGE_SEC,
    });

    return res;
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "មានបញ្ហាក្នុងការចូលប្រព័ន្ធ";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}

function isNewIpHintText(_meta: ReturnType<typeof extractClientMetadata>): string {
  return "";
}
