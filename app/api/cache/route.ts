import { NextResponse } from "next/server";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { getCacheBackend, isRedisConfigured } from "@/lib/cache";
import {
  invalidateAgentsCache,
  invalidateBranchesCache,
  invalidateContractsCache,
  invalidateSettingsCache,
} from "@/lib/data";

/** Admin-only cache status check */
export async function GET() {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const userBranch = await resolveUserBranch(session);
  if (userBranch) {
    return NextResponse.json({ detail: "Forbidden: Admin access only" }, { status: 403 });
  }

  return NextResponse.json({
    backend: getCacheBackend(),
    redisConfigured: isRedisConfigured(),
  });
}

/** Admin-only manual cache invalidation for all app namespaces */
export async function DELETE() {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const userBranch = await resolveUserBranch(session);
  if (userBranch) {
    return NextResponse.json({ detail: "Forbidden: Admin access only" }, { status: 403 });
  }

  await Promise.all([
    invalidateBranchesCache(),
    invalidateSettingsCache(),
    invalidateContractsCache(),
    invalidateAgentsCache(),
  ]);

  return NextResponse.json({
    status: "ok",
    backend: getCacheBackend(),
    invalidated: ["branches", "settings", "auth_users", "contracts", "agents"],
  });
}
