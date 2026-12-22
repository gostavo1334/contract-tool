import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const numericId = Number(id);
  if (!id || !Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ detail: "Invalid contract ID" }, { status: 400 });
  }

  const userBranch = await resolveUserBranch(session);
  const { data, error } = await supabase
    .from("contracts")
    .select("*")
    .eq("id", numericId)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ detail: error.message }, { status: 400 });
  }
  if (!data) {
    return NextResponse.json({ detail: "Contract not found" }, { status: 404 });
  }

  if (
    userBranch &&
    (data.branch_code || "").toUpperCase() !== userBranch.toUpperCase()
  ) {
    return NextResponse.json({ detail: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json(data);
}
