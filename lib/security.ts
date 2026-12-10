import "server-only";
import type { NextRequest } from "next/server";
import { supabase } from "./supabase";
import { getCacheBackend, getRedisClient } from "./cache/redis";

export type SecurityEventType =
  | "login_success"
  | "login_failed"
  | "login_blocked"
  | "logout";

export interface ClientMetadata {
  ipAddress: string;
  country: string;
  region: string;
  city: string;
  latitude: string;
  longitude: string;
  timezone: string;
  deviceType: string;
  os: string;
  browser: string;
  userAgent: string;
}

export interface SecurityLogRow {
  id: number;
  event_type: SecurityEventType;
  username: string;
  display_name: string;
  role: string;
  branch_code: string;
  ip_address: string;
  country: string;
  region: string;
  city: string;
  latitude: string;
  longitude: string;
  timezone: string;
  device_type: string;
  os: string;
  browser: string;
  user_agent: string;
  reason: string;
  is_new_ip: boolean;
  created_at: string;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSec: number;
  remainingAttempts: number;
  reason?: string;
}

export const LOGIN_RATE_LIMIT = {
  WINDOW_SEC: 15 * 60, // 15 minutes
  MAX_FAILS_PER_USER_IP: 5,
  MAX_FAILS_PER_IP: 15,
} as const;

interface MemoryCounter {
  count: number;
  expiresAt: number;
}

const memoryRateLimits = new Map<string, MemoryCounter>();

function safeDecodeHeader(value: string | null): string {
  if (!value) return "";
  try {
    return decodeURIComponent(value).trim();
  } catch {
    return value.trim();
  }
}

function normalizeIp(raw: string): string {
  const cleaned = raw.trim().replace(/^::ffff:/i, "");
  return cleaned || "unknown";
}

function extractIpAddress(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return normalizeIp(first);
  }
  const realIp =
    req.headers.get("x-real-ip") ||
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-vercel-forwarded-for");
  if (realIp) {
    return normalizeIp(realIp.split(",")[0] || realIp);
  }
  return "unknown";
}

export function parseUserAgent(
  ua: string,
  secChUaMobile?: string | null,
  secChUaPlatform?: string | null
): { deviceType: string; os: string; browser: string } {
  const raw = ua || "";
  const lower = raw.toLowerCase();

  // Device type
  let deviceType = "Desktop";
  if (!raw) {
    deviceType = "Unknown";
  } else if (
    /(bot|crawler|spider|curl|wget|postman|insomnia|python-requests|httpclient|headlesschrome)/i.test(
      raw
    )
  ) {
    deviceType = "Bot";
  } else if (/(ipad|tablet|playbook|silk)/i.test(raw) || (/android/i.test(raw) && !/mobile/i.test(raw))) {
    deviceType = "Tablet";
  } else if (
    secChUaMobile === "?1" ||
    /(iphone|ipod|android.*mobile|windows phone|blackberry|mobile)/i.test(raw)
  ) {
    deviceType = "Mobile";
  }

  // OS
  let os = "Unknown";
  const iosMatch = raw.match(/(?:iPhone OS|CPU OS)\s+([\d_]+)/i);
  const androidMatch = raw.match(/Android\s+([\d.]+)/i);
  const macMatch = raw.match(/Mac OS X\s+([\d_]+)/i);
  const winMatch = raw.match(/Windows NT\s+([\d.]+)/i);

  if (iosMatch) {
    os = `iOS ${iosMatch[1].replace(/_/g, ".")}`;
  } else if (androidMatch) {
    os = `Android ${androidMatch[1]}`;
  } else if (winMatch) {
    const ver = winMatch[1];
    const winMap: Record<string, string> = {
      "10.0": "Windows 10/11",
      "6.3": "Windows 8.1",
      "6.2": "Windows 8",
      "6.1": "Windows 7",
    };
    os = winMap[ver] || `Windows ${ver}`;
  } else if (macMatch) {
    os = `macOS ${macMatch[1].replace(/_/g, ".")}`;
  } else if (lower.includes("cros")) {
    os = "ChromeOS";
  } else if (lower.includes("linux")) {
    os = "Linux";
  } else if (secChUaPlatform) {
    os = secChUaPlatform.replace(/^"|"$/g, "");
  }

  // Browser
  let browser = "Unknown";
  const edgeMatch = raw.match(/Edg(?:A|iOS)?\/([\d.]+)/);
  const oprMatch = raw.match(/OPR\/([\d.]+)/);
  const samsungMatch = raw.match(/SamsungBrowser\/([\d.]+)/);
  const firefoxMatch = raw.match(/(?:Firefox|FxiOS)\/([\d.]+)/);
  const chromeMatch = raw.match(/(?:Chrome|CriOS)\/([\d.]+)/);
  const safariMatch = raw.match(/Version\/([\d.]+).*Safari\//);

  if (edgeMatch) {
    browser = `Edge ${edgeMatch[1].split(".")[0]}`;
  } else if (oprMatch) {
    browser = `Opera ${oprMatch[1].split(".")[0]}`;
  } else if (samsungMatch) {
    browser = `Samsung Browser ${samsungMatch[1].split(".")[0]}`;
  } else if (firefoxMatch) {
    browser = `Firefox ${firefoxMatch[1].split(".")[0]}`;
  } else if (chromeMatch) {
    browser = `Chrome ${chromeMatch[1].split(".")[0]}`;
  } else if (safariMatch) {
    browser = `Safari ${safariMatch[1].split(".")[0]}`;
  } else if (lower.includes("curl/")) {
    browser = "curl";
  } else if (lower.includes("postman")) {
    browser = "Postman";
  }

  return { deviceType, os, browser };
}

export function extractClientMetadata(req: NextRequest): ClientMetadata {
  const ipAddress = extractIpAddress(req);
  const userAgent = (req.headers.get("user-agent") || "").slice(0, 500);
  const { deviceType, os, browser } = parseUserAgent(
    userAgent,
    req.headers.get("sec-ch-ua-mobile"),
    req.headers.get("sec-ch-ua-platform")
  );

  const country =
    safeDecodeHeader(req.headers.get("x-vercel-ip-country")) ||
    safeDecodeHeader(req.headers.get("cf-ipcountry")) ||
    "";
  const region = safeDecodeHeader(req.headers.get("x-vercel-ip-country-region"));
  const city = safeDecodeHeader(req.headers.get("x-vercel-ip-city"));
  const latitude = safeDecodeHeader(req.headers.get("x-vercel-ip-latitude"));
  const longitude = safeDecodeHeader(req.headers.get("x-vercel-ip-longitude"));
  const timezone = safeDecodeHeader(req.headers.get("x-vercel-ip-timezone"));

  return {
    ipAddress,
    country,
    region,
    city,
    latitude,
    longitude,
    timezone,
    deviceType,
    os,
    browser,
    userAgent,
  };
}

export function formatLocation(meta: {
  city?: string;
  region?: string;
  country?: string;
  ipAddress?: string;
}): string {
  const parts = [meta.city, meta.region, meta.country].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  if (
    meta.ipAddress === "127.0.0.1" ||
    meta.ipAddress === "::1" ||
    meta.ipAddress === "localhost"
  ) {
    return "Localhost";
  }
  return "Unknown";
}

// ---------------------------------------------------------------------------
// Login Rate Limiting (Upstash Redis with automatic in-memory fallback)
// ---------------------------------------------------------------------------

function rlUserIpKey(ip: string, username: string): string {
  return `mfe:rl:login:u:${ip}:${username.trim().toLowerCase()}`;
}

function rlIpKey(ip: string): string {
  return `mfe:rl:login:ip:${ip}`;
}

function memGetCounter(key: string): { count: number; ttlSec: number } {
  const entry = memoryRateLimits.get(key);
  if (!entry) return { count: 0, ttlSec: 0 };
  const remainingMs = entry.expiresAt - Date.now();
  if (remainingMs <= 0) {
    memoryRateLimits.delete(key);
    return { count: 0, ttlSec: 0 };
  }
  return { count: entry.count, ttlSec: Math.ceil(remainingMs / 1000) };
}

function memIncrCounter(key: string, windowSec: number): { count: number; ttlSec: number } {
  const existing = memGetCounter(key);
  if (existing.count > 0) {
    const entry = memoryRateLimits.get(key)!;
    entry.count += 1;
    return { count: entry.count, ttlSec: existing.ttlSec };
  }
  memoryRateLimits.set(key, {
    count: 1,
    expiresAt: Date.now() + windowSec * 1000,
  });
  return { count: 1, ttlSec: windowSec };
}

async function getCounter(key: string): Promise<{ count: number; ttlSec: number }> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const [rawCount, rawTtl] = await Promise.all([
        redis.get<number>(key),
        redis.ttl(key),
      ]);
      const count = typeof rawCount === "number" ? rawCount : Number(rawCount || 0);
      const ttlSec = typeof rawTtl === "number" && rawTtl > 0 ? rawTtl : 0;
      return { count: Number.isFinite(count) ? count : 0, ttlSec };
    } catch (err) {
      console.warn(`[security] Redis rate-limit GET failed for "${key}":`, err);
    }
  }
  return memGetCounter(key);
}

async function incrCounter(
  key: string,
  windowSec: number
): Promise<{ count: number; ttlSec: number }> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const count = await redis.incr(key);
      let ttlSec = windowSec;
      if (count === 1) {
        await redis.expire(key, windowSec);
      } else {
        const existingTtl = await redis.ttl(key);
        if (existingTtl > 0) {
          ttlSec = existingTtl;
        } else {
          await redis.expire(key, windowSec);
        }
      }
      return { count, ttlSec };
    } catch (err) {
      console.warn(`[security] Redis rate-limit INCR failed for "${key}":`, err);
    }
  }
  return memIncrCounter(key, windowSec);
}

async function delCounter(key: string): Promise<void> {
  memoryRateLimits.delete(key);
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.del(key);
    } catch (err) {
      console.warn(`[security] Redis rate-limit DEL failed for "${key}":`, err);
    }
  }
}

export async function checkLoginRateLimit(
  ipAddress: string,
  username: string
): Promise<RateLimitCheckResult> {
  const [userIp, ipOnly] = await Promise.all([
    getCounter(rlUserIpKey(ipAddress, username)),
    getCounter(rlIpKey(ipAddress)),
  ]);

  if (userIp.count >= LOGIN_RATE_LIMIT.MAX_FAILS_PER_USER_IP) {
    return {
      allowed: false,
      retryAfterSec: userIp.ttlSec || LOGIN_RATE_LIMIT.WINDOW_SEC,
      remainingAttempts: 0,
      reason: `Too many failed attempts for account (${userIp.count}/${LOGIN_RATE_LIMIT.MAX_FAILS_PER_USER_IP})`,
    };
  }

  if (ipOnly.count >= LOGIN_RATE_LIMIT.MAX_FAILS_PER_IP) {
    return {
      allowed: false,
      retryAfterSec: ipOnly.ttlSec || LOGIN_RATE_LIMIT.WINDOW_SEC,
      remainingAttempts: 0,
      reason: `Too many failed attempts from IP (${ipOnly.count}/${LOGIN_RATE_LIMIT.MAX_FAILS_PER_IP})`,
    };
  }

  return {
    allowed: true,
    retryAfterSec: 0,
    remainingAttempts: Math.max(
      0,
      LOGIN_RATE_LIMIT.MAX_FAILS_PER_USER_IP - userIp.count
    ),
  };
}

export async function recordLoginFailure(
  ipAddress: string,
  username: string
): Promise<{
  userAttempts: number;
  ipAttempts: number;
  remainingAttempts: number;
  retryAfterSec: number;
}> {
  const [userRes, ipRes] = await Promise.all([
    incrCounter(rlUserIpKey(ipAddress, username), LOGIN_RATE_LIMIT.WINDOW_SEC),
    incrCounter(rlIpKey(ipAddress), LOGIN_RATE_LIMIT.WINDOW_SEC),
  ]);

  return {
    userAttempts: userRes.count,
    ipAttempts: ipRes.count,
    remainingAttempts: Math.max(
      0,
      LOGIN_RATE_LIMIT.MAX_FAILS_PER_USER_IP - userRes.count
    ),
    retryAfterSec: Math.max(userRes.ttlSec, ipRes.ttlSec),
  };
}

export async function clearLoginFailures(
  ipAddress: string,
  username: string
): Promise<void> {
  await delCounter(rlUserIpKey(ipAddress, username));
}

export async function unlockLoginRateLimit(
  ipAddress: string,
  username?: string
): Promise<void> {
  await delCounter(rlIpKey(ipAddress));
  if (username) {
    await delCounter(rlUserIpKey(ipAddress, username));
  }
}

export function getRateLimitBackend(): "upstash-redis" | "memory-fallback" {
  return getCacheBackend();
}

// ---------------------------------------------------------------------------
// Security Audit Logging (Supabase)
// ---------------------------------------------------------------------------

async function detectIsNewIp(username: string, ipAddress: string): Promise<boolean> {
  if (
    !username ||
    !ipAddress ||
    ipAddress === "unknown" ||
    ipAddress === "127.0.0.1" ||
    ipAddress === "::1"
  ) {
    return false;
  }

  try {
    const { data: sameIp } = await supabase
      .from("security_logs")
      .select("id")
      .eq("event_type", "login_success")
      .ilike("username", username)
      .eq("ip_address", ipAddress)
      .limit(1);

    if (sameIp && sameIp.length > 0) {
      return false;
    }

    const { data: anyPrior } = await supabase
      .from("security_logs")
      .select("id")
      .eq("event_type", "login_success")
      .ilike("username", username)
      .limit(1);

    return Boolean(anyPrior && anyPrior.length > 0);
  } catch {
    return false;
  }
}

export async function logSecurityEvent(params: {
  eventType: SecurityEventType;
  username: string;
  displayName?: string;
  role?: string;
  branchCode?: string | null;
  meta: ClientMetadata;
  reason?: string;
}): Promise<{ id: number | null; isNewIp: boolean }> {
  const isNewIp =
    params.eventType === "login_success"
      ? await detectIsNewIp(params.username, params.meta.ipAddress)
      : false;

  try {
    const { data, error } = await supabase
      .from("security_logs")
      .insert({
        event_type: params.eventType,
        username: params.username || "",
        display_name: params.displayName || "",
        role: params.role || "",
        branch_code: params.branchCode || "",
        ip_address: params.meta.ipAddress,
        country: params.meta.country,
        region: params.meta.region,
        city: params.meta.city,
        latitude: params.meta.latitude,
        longitude: params.meta.longitude,
        timezone: params.meta.timezone,
        device_type: params.meta.deviceType,
        os: params.meta.os,
        browser: params.meta.browser,
        user_agent: params.meta.userAgent,
        reason: params.reason || "",
        is_new_ip: isNewIp,
      })
      .select("id")
      .single();

    if (error) {
      console.warn("[security] Failed to insert security_log:", error.message);
      return { id: null, isNewIp };
    }

    return { id: data?.id ?? null, isNewIp };
  } catch (err) {
    console.warn("[security] Exception inserting security_log:", err);
    return { id: null, isNewIp };
  }
}

// ---------------------------------------------------------------------------
// Telegram & Email Security Alerts
// ---------------------------------------------------------------------------

function escapeHtml(input: string): string {
  return (input || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function getAlertConfigStatus(): {
  telegram: boolean;
  email: boolean;
  events: string[];
} {
  const telegram = Boolean(
    process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID
  );
  const email = Boolean(
    process.env.RESEND_API_KEY && process.env.SECURITY_ALERT_EMAIL_TO
  );
  const rawEvents =
    process.env.SECURITY_ALERT_EVENTS ||
    "login_success,login_failed,login_blocked";
  const events = rawEvents
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return { telegram, email, events };
}

function buildAlertContent(params: {
  eventType: SecurityEventType | "test";
  username: string;
  role?: string;
  branchCode?: string | null;
  meta: ClientMetadata;
  reason?: string;
  isNewIp?: boolean;
}): { subject: string; telegramHtml: string; emailHtml: string } {
  const location = formatLocation(params.meta);
  const device = `${params.meta.deviceType} · ${params.meta.os} · ${params.meta.browser}`;
  const timeStr = new Date().toLocaleString("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    hour12: false,
  });

  const badgeMap: Record<string, { emoji: string; label: string }> = {
    login_success: params.isNewIp
      ? { emoji: "🟡", label: "Login Success (NEW IP)" }
      : { emoji: "🟢", label: "Login Success" },
    login_failed: { emoji: "🔴", label: "Failed Login Attempt" },
    login_blocked: { emoji: "🚨", label: "Login Blocked (Rate Limited)" },
    logout: { emoji: "⚪", label: "Logout" },
    test: { emoji: "🔔", label: "Security Alert Test" },
  };

  const badge = badgeMap[params.eventType] || {
    emoji: "ℹ️",
    label: params.eventType,
  };

  const userDisplay = params.branchCode
    ? `${params.username} (${params.branchCode})`
    : params.role
    ? `${params.username} (${params.role})`
    : params.username || "unknown";

  const subject = `[Security] ${badge.label} — ${userDisplay}`;

  const lines = [
    `${badge.emoji} <b>${escapeHtml(badge.label)}</b>`,
    `<b>App:</b> Metfone Express Contract Filler`,
    `<b>User:</b> <code>${escapeHtml(userDisplay)}</code>`,
    `<b>IP:</b> <code>${escapeHtml(params.meta.ipAddress)}</code>`,
    `<b>Location:</b> ${escapeHtml(location)}`,
    `<b>Device:</b> ${escapeHtml(device)}`,
    ...(params.reason ? [`<b>Reason:</b> ${escapeHtml(params.reason)}`] : []),
    `<b>Time (ICT):</b> ${escapeHtml(timeStr)}`,
  ];

  const telegramHtml = lines.join("\n");

  const emailHtml = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;padding:16px;border:1px solid #e2e8f0;border-radius:10px;">
      <h2 style="margin:0 0 12px;font-size:18px;">${badge.emoji} ${escapeHtml(badge.label)}</h2>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">
        <tr><td style="padding:6px 8px;color:#64748b;width:110px;">User</td><td style="padding:6px 8px;"><b>${escapeHtml(userDisplay)}</b></td></tr>
        <tr><td style="padding:6px 8px;color:#64748b;">IP Address</td><td style="padding:6px 8px;"><code>${escapeHtml(params.meta.ipAddress)}</code></td></tr>
        <tr><td style="padding:6px 8px;color:#64748b;">Location</td><td style="padding:6px 8px;">${escapeHtml(location)}</td></tr>
        <tr><td style="padding:6px 8px;color:#64748b;">Device</td><td style="padding:6px 8px;">${escapeHtml(device)}</td></tr>
        ${params.reason ? `<tr><td style="padding:6px 8px;color:#64748b;">Reason</td><td style="padding:6px 8px;color:#b91c1c;">${escapeHtml(params.reason)}</td></tr>` : ""}
        <tr><td style="padding:6px 8px;color:#64748b;">Time (ICT)</td><td style="padding:6px 8px;">${escapeHtml(timeStr)}</td></tr>
      </table>
    </div>
  `.trim();

  return { subject, telegramHtml, emailHtml };
}

export async function sendSecurityAlert(params: {
  eventType: SecurityEventType | "test";
  username: string;
  role?: string;
  branchCode?: string | null;
  meta: ClientMetadata;
  reason?: string;
  isNewIp?: boolean;
}): Promise<{ telegramSent: boolean; emailSent: boolean; errors: string[] }> {
  const cfg = getAlertConfigStatus();
  const errors: string[] = [];
  let telegramSent = false;
  let emailSent = false;

  if (params.eventType !== "test" && !cfg.events.includes(params.eventType)) {
    return { telegramSent, emailSent, errors };
  }

  if (!cfg.telegram && !cfg.email) {
    return { telegramSent, emailSent, errors };
  }

  const { subject, telegramHtml, emailHtml } = buildAlertContent(params);

  const tasks: Promise<void>[] = [];

  if (cfg.telegram) {
    const token = process.env.TELEGRAM_BOT_TOKEN!;
    const chatId = process.env.TELEGRAM_CHAT_ID!;
    tasks.push(
      fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text: telegramHtml,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      })
        .then(async (res) => {
          if (res.ok) {
            telegramSent = true;
          } else {
            const txt = await res.text().catch(() => "");
            errors.push(`Telegram HTTP ${res.status}: ${txt.slice(0, 150)}`);
          }
        })
        .catch((err) => {
          errors.push(`Telegram error: ${err?.message || String(err)}`);
        })
    );
  }

  if (cfg.email) {
    const apiKey = process.env.RESEND_API_KEY!;
    const to = process.env.SECURITY_ALERT_EMAIL_TO!
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const from =
      process.env.SECURITY_ALERT_EMAIL_FROM ||
      "Security Alerts <onboarding@resend.dev>";

    tasks.push(
      fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          from,
          to,
          subject,
          html: emailHtml,
        }),
      })
        .then(async (res) => {
          if (res.ok) {
            emailSent = true;
          } else {
            const txt = await res.text().catch(() => "");
            errors.push(`Email HTTP ${res.status}: ${txt.slice(0, 150)}`);
          }
        })
        .catch((err) => {
          errors.push(`Email error: ${err?.message || String(err)}`);
        })
    );
  }

  await Promise.all(tasks);
  if (errors.length > 0) {
    console.warn("[security] Alert delivery issues:", errors);
  }
  return { telegramSent, emailSent, errors };
}
