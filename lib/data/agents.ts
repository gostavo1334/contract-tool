import "server-only";
import { supabase } from "@/lib/supabase";
import { type Agent } from "@/lib/shared";
import { toLatinDigits } from "@/lib/khmer";
import {
  CACHE_KEYS,
  CACHE_NAMESPACES,
  CACHE_TTL,
  bumpCacheVersion,
  cacheGetOrSet,
  getCacheVersion,
} from "@/lib/cache";

export interface AgentsPageResult {
  agents: Agent[];
  total: number;
  hasMore: boolean;
}

export async function getAgentsPageCached(
  userBranch: string | null,
  opts: { q?: string; offset?: number; limit?: number } = {}
): Promise<AgentsPageResult> {
  const trimmedQ = (opts.q || "").trim();
  const qNorm = toLatinDigits(trimmedQ);
  const offset = Math.max(0, Math.floor(opts.offset || 0));
  const limit = Math.min(200, Math.max(1, Math.floor(opts.limit || 100)));

  const ver = await getCacheVersion(CACHE_NAMESPACES.AGENTS);
  const key = CACHE_KEYS.agentsPage(ver, userBranch, offset, limit, trimmedQ);

  return cacheGetOrSet<AgentsPageResult>(key, CACHE_TTL.AGENTS, async () => {
    let query = supabase
      .from("agents")
      .select("*", { count: "exact" })
      .order("id", { ascending: false })
      .range(offset, offset + limit - 1);

    if (userBranch) {
      query = query.or(`branch_code.eq.${userBranch},agent_code.ilike.${userBranch}%`);
    }

    if (trimmedQ) {
      query = query.or(
        `agent_code.ilike.%${trimmedQ}%,name_kh.ilike.%${trimmedQ}%,name_latin.ilike.%${trimmedQ}%,phone.ilike.%${trimmedQ}%,phone_norm.ilike.%${qNorm}%,id_number.ilike.%${trimmedQ}%,id_number_norm.ilike.%${qNorm}%`
      );
    }

    const { data, count, error } = await query;
    if (error) throw error;

    const agents = (data || []) as Agent[];
    const total = typeof count === "number" ? count : offset + agents.length;
    return {
      agents,
      total,
      hasMore: offset + agents.length < total,
    };
  });
}

export async function invalidateAgentsCache(): Promise<void> {
  await bumpCacheVersion(CACHE_NAMESPACES.AGENTS);
}
