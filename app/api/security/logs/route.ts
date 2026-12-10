import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import {
  extractClientMetadata,
  getAlertConfigStatus,
  getRateLimitBackend,
  LOGIN_RATE_LIMIT,
  sendSecurityAlert,
  unlockLoginRateLimit,
} from "@/lib/security";

async function requireAdmin() {
  const session = await getSessionUser();
  if (!session) {
    return {
      session: null,
      error: NextResponse.json({ detail: "Unauthorized" }, { status: 401 }),
    };
  }
  const userBranch = await resolveUserBranch(session);
  if (session.role !== "admin" || userBranch) {
    return {
      session: null,
      error: NextResponse.json(
        { detail: "Forbidden: Admin access only" },
        { status: 403 }
      ),
    };
  }
  return { session, error: null };
}

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;

  try {
    const { searchParams } = new URL(req.url);
    const eventType = (searchParams.get("event_type") || "all").trim();
    const q = (searchParams.get("q") || "").trim();
    const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") || 50) || 50));
    const offset = Math.max(0, Number(searchParams.get("offset") || 0) || 0);

    let query = supabase
      .from("security_logs")
      .select("*", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (
      eventType &&
      eventType !== "all" &&
      ["login_success", "login_failed", "login_blocked", "logout"].includes(eventType)
    ) {
      query = query.eq("event_type", eventType);
    }

    if (q) {
      const safe = q.replace(/[%_,()]/g, "");
      if (safe) {
        query = query.or(
          `username.ilike.%${safe}%,ip_address.ilike.%${safe}%,city.ilike.%${safe}%,country.ilike.%${safe}%,os.ilike.%${safe}%,browser.ilike.%${safe}%,reason.ilike.%${safe}%`
        );
      }
    }

    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [logsRes, summaryRes] = await Promise.all([
      query,
      supabase
        .from("security_logs")
        .select("event_type, ip_address")
        .gte("created_at", since24h)
        .limit(2000),
    ]);

    if (logsRes.error) {
      return NextResponse.json(
        { detail: logsRes.error.message },
        { status: 500 }
      );
    }

    const rows24h = summaryRes.data || [];
    let success24h = 0;
    let failed24h = 0;
    let blocked24h = 0;
    const uniqueIps = new Set<string>();

    for (const row of rows24h) {
      if (row.event_type === "login_success") success24h++;
      else if (row.event_type === "login_failed") failed24h++;
      else if (row.event_type === "login_blocked") blocked24h++;
      if (row.ip_address && row.ip_address !== "unknown") {
        uniqueIps.add(row.ip_address);
      }
    }

    return NextResponse.json({
      logs: logsRes.data || [],
      total: logsRes.count ?? 0,
      limit,
      offset,
      summary: {
        total24h: rows24h.length,
        success24h,
        failed24h,
        blocked24h,
        uniqueIps24h: uniqueIps.size,
      },
      rateLimit: {
        backend: getRateLimitBackend(),
        windowMinutes: Math.round(LOGIN_RATE_LIMIT.WINDOW_SEC / 60),
        maxFailsPerUserIp: LOGIN_RATE_LIMIT.MAX_FAILS_PER_USER_IP,
        maxFailsPerIp: LOGIN_RATE_LIMIT.MAX_FAILS_PER_IP,
      },
      alerts: getAlertConfigStatus(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load security logs";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { session, error } = await requireAdmin();
  if (error || !session) return error!;

  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "test_alert") {
      const cfg = getAlertConfigStatus();
      if (!cfg.telegram && !cfg.email) {
        return NextResponse.json(
          {
            detail:
              "No alert channel configured yet. Set TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (or RESEND_API_KEY + SECURITY_ALERT_EMAIL_TO) in your environment variables.",
          },
          { status: 400 }
        );
      }
      const meta = extractClientMetadata(req);
      const result = await sendSecurityAlert({
        eventType: "test",
        username: session.username,
        role: session.role,
        meta,
        reason: "Manual test triggered from Admin Security Logs",
      });
      return NextResponse.json({
        status: "ok",
        ...result,
      });
    }

    if (action === "unlock_ip") {
      const ip = String(body.ip || "").trim();
      const username = body.username ? String(body.username).trim() : undefined;
      if (!ip) {
        return NextResponse.json({ detail: "Missing IP address" }, { status: 400 });
      }
      await unlockLoginRateLimit(ip, username);
      return NextResponse.json({ status: "ok", unlockedIp: ip });
    }

    return NextResponse.json({ detail: "Unknown action" }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Action failed";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}
