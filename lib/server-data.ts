import { supabase } from "@/lib/supabase";
import { type Agent } from "@/lib/shared";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { toLatinDigits } from "@/lib/khmer";
import { getTagReference } from "@/lib/cache";
import {
  computeNextContractNo,
  getAgentsPageCached,
  getAppSettings,
  getRawBranches,
  getRecentContracts,
  type AgentsPageResult,
} from "@/lib/data";

const PAGE_SIZE = 1000;

export type { AgentsPageResult };

/** Fetch a single page of agents (default 100 rows) with exact total count (cached via Redis). */
export async function fetchAgentsPage(
  userBranch: string | null,
  opts: { q?: string; offset?: number; limit?: number } = {}
): Promise<AgentsPageResult> {
  return getAgentsPageCached(userBranch, opts);
}

/** Fetch all matching agents across PostgREST 1,000-row pages (used for CSV export). */
export async function fetchAllAgents(userBranch: string | null, q = ""): Promise<Agent[]> {
  const trimmedQ = q.trim();
  const qNorm = toLatinDigits(trimmedQ);
  const all: Agent[] = [];

  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from("agents")
      .select("*")
      .order("id", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);

    if (userBranch) {
      query = query.or(`branch_code.eq.${userBranch},agent_code.ilike.${userBranch}%`);
    }

    if (trimmedQ) {
      query = query.or(
        `agent_code.ilike.%${trimmedQ}%,name_kh.ilike.%${trimmedQ}%,name_latin.ilike.%${trimmedQ}%,phone.ilike.%${trimmedQ}%,phone_norm.ilike.%${qNorm}%,id_number.ilike.%${trimmedQ}%,id_number_norm.ilike.%${qNorm}%`
      );
    }

    const { data, error } = await query;
    if (error) throw error;
    const batch = (data || []) as Agent[];
    all.push(...batch);
    if (batch.length < PAGE_SIZE) break;
  }

  return all;
}

export async function getInitData() {
  const sessionUser = await getSessionUser();
  const userBranch = sessionUser ? await resolveUserBranch(sessionUser) : null;

  const [rawBranches, settings, contracts, agentsPage] = await Promise.all([
    getRawBranches(),
    getAppSettings(),
    sessionUser ? getRecentContracts(userBranch, 50) : Promise.resolve([]),
    sessionUser
      ? fetchAgentsPage(userBranch, { offset: 0, limit: 100 })
      : Promise.resolve({ agents: [] as Agent[], total: 0, hasMore: false }),
  ]);

  const tagReference = getTagReference();
  const branches = computeNextContractNo(rawBranches, contracts);

  const today = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());

  let visibleBranches = branches;
  if (userBranch) {
    visibleBranches = branches.filter((b) => b.code.toUpperCase() === userBranch);
    if (visibleBranches.length === 0) {
      visibleBranches = branches;
    }
  }

  const effectiveUser = sessionUser
    ? {
        ...sessionUser,
        branchCode: userBranch,
      }
    : null;

  return {
    today,
    branches: visibleBranches,
    settings,
    tag_reference: tagReference,
    recent_contracts: sessionUser ? contracts : [],
    agents: sessionUser ? agentsPage.agents : [],
    agents_count: sessionUser ? agentsPage.total : 0,
    current_user: effectiveUser,
  };
}
