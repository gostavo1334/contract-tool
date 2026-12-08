import { supabase } from "@/lib/supabase";
import { type Branch, type Agent, type ContractRecord, type Settings } from "@/lib/shared";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { toLatinDigits } from "@/lib/khmer";
import fs from "fs";
import path from "path";

const PAGE_SIZE = 1000;

export interface AgentsPageResult {
  agents: Agent[];
  total: number;
  hasMore: boolean;
}

/** Fetch a single page of agents (default 100 rows) with exact total count. */
export async function fetchAgentsPage(
  userBranch: string | null,
  opts: { q?: string; offset?: number; limit?: number } = {}
): Promise<AgentsPageResult> {
  const trimmedQ = (opts.q || "").trim();
  const qNorm = toLatinDigits(trimmedQ);
  const offset = Math.max(0, Math.floor(opts.offset || 0));
  const limit = Math.min(200, Math.max(1, Math.floor(opts.limit || 100)));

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

  let contractsQuery = supabase.from("contracts").select("*").order("id", { ascending: false });

  if (userBranch) {
    contractsQuery = contractsQuery.eq("branch_code", userBranch);
  }

  const [branchesRes, settingsRes, contractsRes, agentsPage] = await Promise.all([
    supabase.from("branches").select("*").order("code", { ascending: true }),
    supabase.from("settings").select("*"),
    sessionUser ? contractsQuery.limit(50) : Promise.resolve({ data: [] }),
    sessionUser
      ? fetchAgentsPage(userBranch, { offset: 0, limit: 100 })
      : Promise.resolve({ agents: [] as Agent[], total: 0, hasMore: false }),
  ]);

  // Load tag reference
  let tagReference = { new_template: [], old_template: [] };
  try {
    const tagPath = path.join(process.cwd(), "templates", "tag_reference.json");
    if (fs.existsSync(tagPath)) {
      tagReference = JSON.parse(fs.readFileSync(tagPath, "utf-8"));
    }
  } catch (e) {
    console.error("Error reading tag_reference.json:", e);
  }

  // Calculate next_contract_no for each branch
  const contracts = (contractsRes.data || []) as ContractRecord[];
  const branches = ((branchesRes.data || []) as any[]).map((b) => {
    const code = b.code.toUpperCase();
    let maxHist = 0;
    for (const c of contracts) {
      const cno = (c.contract_no || "").toUpperCase();
      if (cno.startsWith(code)) {
        const numPart = parseInt(cno.slice(code.length), 10);
        if (!isNaN(numPart) && numPart > maxHist) {
          maxHist = numPart;
        }
      }
    }
    const nextNum = Math.max(b.next_seq || 1, maxHist + 1);
    const next_contract_no = `${code}${String(nextNum).padStart(3, "0")}`;
    return {
      ...b,
      next_contract_no,
    } as Branch;
  });

  const settingsMap: Record<string, any> = {};
  for (const s of settingsRes.data || []) {
    settingsMap[s.key] = s.value;
  }
  const settings: Settings = {
    new_digit_style: settingsMap.new_digit_style || "khmer",
    old_digit_style: settingsMap.old_digit_style || "latin",
  };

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
