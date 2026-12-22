import crypto from "crypto";
import { cookies } from "next/headers";
import { supabase } from "./supabase";
import {
  CACHE_KEYS,
  CACHE_TTL,
  cacheDel,
  cacheGet,
  cacheGetOrSet,
  cacheGetStrict,
  cacheSet,
} from "./cache";
import { getBranchByCode } from "./data/branches";

export const SESSION_COOKIE_NAME = "mf_auth_session";
export const SESSION_MAX_AGE_SEC = 60 * 60 * 2; // 2 hours

export interface SessionUser {
  username: string;
  displayName: string;
  role: "admin" | "staff";
  branchCode?: string | null;
  sid?: string;
  exp: number;
}

export interface StoredUser {
  username: string;
  displayName: string;
  role: "admin" | "staff";
  branchCode?: string | null;
  passwordHash: string;
  createdAt: string;
}

function getAuthSecret(): string {
  return (
    process.env.AUTH_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    "metfone-express-contract-secret-2026"
  );
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = (storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function signSession(user: Omit<SessionUser, "exp">): string {
  const payload: SessionUser = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

/**
 * Creates a single active session for the given user (invalidating any previous
 * device/browser session for the same username) with a 2-hour TTL.
 */
export async function createActiveSession(
  user: Omit<SessionUser, "exp" | "sid">
): Promise<{ token: string; sid: string; exp: number }> {
  const sid = crypto.randomBytes(16).toString("hex");
  const exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SEC;
  await cacheSet(CACHE_KEYS.activeSession(user.username), sid, SESSION_MAX_AGE_SEC);
  const token = signSession({ ...user, sid });
  return { token, sid, exp };
}

const REVOKED_PREFIX = "REVOKED:";

/**
 * Revokes the active session in Redis only if the caller's `sid` matches the
 * currently stored active session (so a kicked-out device never revokes a newer login).
 */
export async function revokeActiveSession(username: string, sid?: string): Promise<void> {
  if (!username || !sid) return;
  const key = CACHE_KEYS.activeSession(username);
  const activeSid = await cacheGet<string>(key);
  if (!activeSid || activeSid === sid) {
    await cacheSet(key, `${REVOKED_PREFIX}${sid}`, SESSION_MAX_AGE_SEC);
  }
}

export function verifySession(token: string | undefined): SessionUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as SessionUser;
    if (!parsed.username || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getSessionStatus(): Promise<{
  user: SessionUser | null;
  reason: "ok" | "none" | "expired" | "replaced";
}> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (!token) return { user: null, reason: "none" };

    const parsed = verifySession(token);
    if (!parsed) return { user: null, reason: "expired" };
    if (!parsed.sid) return { user: null, reason: "expired" };

    const key = CACHE_KEYS.activeSession(parsed.username);
    const lookup = await cacheGetStrict<string>(key);

    // On transient Redis errors, trust the valid signed cookie rather than
    // triggering a false logout and wiping the session cookie.
    if (!lookup.ok) {
      return { user: parsed, reason: "ok" };
    }

    const activeSid = lookup.value;

    // Explicit logout revocation marker for this session
    if (activeSid === `${REVOKED_PREFIX}${parsed.sid}`) {
      return { user: null, reason: "expired" };
    }

    // Another device signed in with a different session ID
    if (activeSid && !activeSid.startsWith(REVOKED_PREFIX) && activeSid !== parsed.sid) {
      return { user: null, reason: "replaced" };
    }

    // If the cache key is missing (e.g. unshared in-memory fallback across
    // serverless instances, Redis eviction/restart, or transient login write failure),
    // trust the cryptographically valid, unexpired signed cookie and re-sync it.
    if (!activeSid) {
      const remainingSec = parsed.exp - Math.floor(Date.now() / 1000);
      if (remainingSec > 0) {
        cacheSet(key, parsed.sid, remainingSec).catch(() => {});
      }
      return { user: parsed, reason: "ok" };
    }

    return { user: parsed, reason: "ok" };
  } catch {
    return { user: null, reason: "none" };
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const { user } = await getSessionStatus();
  return user;
}

export async function getOrInitAuthUsers(): Promise<StoredUser[]> {
  return cacheGetOrSet<StoredUser[]>(
    CACHE_KEYS.authUsers,
    CACHE_TTL.AUTH_USERS,
    async () => {
      const { data } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "auth_users")
        .maybeSingle();

      let parsed: unknown = data?.value;
      if (typeof parsed === "string") {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          parsed = null;
        }
      }
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed as StoredUser[];
      }

      // Seed default admin account if none exists yet
      const defaultAdmin: StoredUser = {
        username: process.env.AUTH_ADMIN_USER || "admin",
        displayName: "Administrator",
        role: "admin",
        branchCode: null,
        passwordHash: hashPassword(process.env.AUTH_ADMIN_PASS || "Abcapple20191@"),
        createdAt: new Date().toISOString(),
      };

      await supabase.from("settings").upsert({
        key: "auth_users",
        value: [defaultAdmin],
      });

      return [defaultAdmin];
    }
  );
}

export async function saveAuthUsers(users: StoredUser[]): Promise<void> {
  await supabase.from("settings").upsert({
    key: "auth_users",
    value: users,
  });
  await cacheDel(CACHE_KEYS.authUsers, CACHE_KEYS.settingsAll);
}

export async function resolveUserBranch(user: { username: string; role: string; branchCode?: string | null }): Promise<string | null> {
  if (user.branchCode && user.branchCode.trim()) {
    return user.branchCode.trim().toUpperCase();
  }
  // If username matches a branch code (case-insensitive) e.g. "mona", "bat", "PNPA"
  const clean = (user.username || "").trim().toUpperCase();
  if (clean && clean !== "ADMIN" && clean !== (process.env.AUTH_ADMIN_USER || "admin").toUpperCase()) {
    const branch = await getBranchByCode(clean);
    if (branch && branch.code) {
      return branch.code.toUpperCase();
    }
  }
  return null;
}
