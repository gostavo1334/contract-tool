import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const userBranch = await resolveUserBranch(session);

  const agentIdParam = req.nextUrl.searchParams.get("agent_id");
  const agentCodeParam = req.nextUrl.searchParams.get("agent_code");
  const limitParam = Number(req.nextUrl.searchParams.get("limit") || 100);
  const safeLimit = Number.isFinite(limitParam) ? Math.min(Math.max(1, Math.floor(limitParam)), 500) : 100;

  let query = supabase.from("contracts").select("*").order("id", { ascending: false });
  if (userBranch) {
    query = query.eq("branch_code", userBranch);
  }
  if (agentIdParam || agentCodeParam) {
    const filters: string[] = [];
    if (agentIdParam && !isNaN(Number(agentIdParam))) {
      filters.push(`agent_id.eq.${Number(agentIdParam)}`);
    }
    if (agentCodeParam && agentCodeParam.trim()) {
      const safeCode = agentCodeParam.trim().replace(/[,()]/g, "");
      filters.push(`contract_no.ilike.${safeCode}`);
    }
    if (filters.length > 0) {
      query = query.or(filters.join(","));
    }
  }
  const { data, error } = await query.limit(safeLimit);
  if (error) {
    return NextResponse.json({ detail: error.message }, { status: 400 });
  }
  return NextResponse.json(data || []);
}
