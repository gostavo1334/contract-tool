import "server-only";
import { Redis } from "@upstash/redis";
import { CACHE_KEYS } from "./keys";

interface MemoryEntry {
  value: unknown;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 500;
const memoryStore = new Map<string, MemoryEntry>();
const memoryVersions = new Map<string, number>();

let redisClient: Redis | null | undefined;

function resolveRedisConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    "";

  if (url && token) {
    return { url, token };
  }
  return null;
}

export function isRedisConfigured(): boolean {
  return resolveRedisConfig() !== null;
}

export function getCacheBackend(): "upstash-redis" | "memory-fallback" {
  return isRedisConfigured() ? "upstash-redis" : "memory-fallback";
}

/** Lazy initialization so `next build` never fails when env vars are unset. */
export function getRedisClient(): Redis | null {
  if (redisClient !== undefined) return redisClient;

  const cfg = resolveRedisConfig();
  if (!cfg) {
    redisClient = null;
    return null;
  }

  redisClient = new Redis({
    url: cfg.url,
    token: cfg.token,
  });
  return redisClient;
}

function memoryGet<T>(key: string): T | null {
  const entry = memoryStore.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryStore.delete(key);
    return null;
  }
  return entry.value as T;
}

function memorySet<T>(key: string, value: T, ttlSeconds: number): void {
  if (memoryStore.size >= MAX_MEMORY_ENTRIES && !memoryStore.has(key)) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey !== undefined) {
      memoryStore.delete(oldestKey);
    }
  }
  memoryStore.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const value = await redis.get<T>(key);
      return value ?? null;
    } catch (err) {
      console.warn(`[cache] Redis GET failed for "${key}", falling back to memory:`, err);
    }
  }
  return memoryGet<T>(key);
}

/**
 * Like `cacheGet`, but distinguishes between a confirmed cache miss,
 * a transient Redis failure (`ok: false`), and an unshared in-memory fallback.
 */
export async function cacheGetStrict<T>(
  key: string
): Promise<{ ok: boolean; backend: "redis" | "memory"; value: T | null }> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const value = await redis.get<T>(key);
      return { ok: true, backend: "redis", value: value ?? null };
    } catch (err) {
      console.warn(`[cache] Redis GET failed for "${key}":`, err);
      return { ok: false, backend: "redis", value: null };
    }
  }
  return { ok: true, backend: "memory", value: memoryGet<T>(key) };
}

export async function cacheSet<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.set(key, value, { ex: ttlSeconds });
      return;
    } catch (err) {
      console.warn(`[cache] Redis SET failed for "${key}", falling back to memory:`, err);
    }
  }
  memorySet(key, value, ttlSeconds);
}

export async function cacheDel(...keys: string[]): Promise<void> {
  const validKeys = keys.filter(Boolean);
  if (validKeys.length === 0) return;

  for (const key of validKeys) {
    memoryStore.delete(key);
  }

  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.del(...validKeys);
    } catch (err) {
      console.warn(`[cache] Redis DEL failed for [${validKeys.join(", ")}]:`, err);
    }
  }
}

/**
 * Cache-aside helper: returns cached value if present, otherwise runs `fetcher`
 * and stores the result with the given TTL (seconds).
 */
export async function cacheGetOrSet<T>(
  key: string,
  ttlSeconds: number,
  fetcher: () => Promise<T>
): Promise<T> {
  const cached = await cacheGet<T>(key);
  if (cached !== null) {
    return cached;
  }

  const fresh = await fetcher();
  await cacheSet(key, fresh, ttlSeconds);
  return fresh;
}

/**
 * Versioned namespace counter for O(1) bulk invalidation of paginated/filtered keys
 * without running expensive Redis SCAN/KEYS commands.
 */
export async function getCacheVersion(namespace: string): Promise<number> {
  const verKey = CACHE_KEYS.version(namespace);
  const redis = getRedisClient();
  if (redis) {
    try {
      const val = await redis.get<number>(verKey);
      if (typeof val === "number" && Number.isFinite(val)) {
        return val;
      }
      return 1;
    } catch (err) {
      console.warn(`[cache] Redis version GET failed for "${namespace}":`, err);
    }
  }
  return memoryVersions.get(namespace) ?? 1;
}

export async function bumpCacheVersion(namespace: string): Promise<number> {
  const nextMem = (memoryVersions.get(namespace) ?? 1) + 1;
  memoryVersions.set(namespace, nextMem);

  const verKey = CACHE_KEYS.version(namespace);
  const redis = getRedisClient();
  if (redis) {
    try {
      const next = await redis.incr(verKey);
      return next;
    } catch (err) {
      console.warn(`[cache] Redis version INCR failed for "${namespace}":`, err);
    }
  }
  return nextMem;
}
