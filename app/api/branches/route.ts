import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { getBranchesWithNextNo, invalidateBranchesCache } from "@/lib/data";

export async function GET() {
  try {
    const branches = await getBranchesWithNextNo();
    return NextResponse.json(branches);
  } catch (err: any) {
    return NextResponse.json({ detail: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session) {
    return NextResponse.json({ detail: "Unauthorized" }, { status: 401 });
  }
  const userBranch = await resolveUserBranch(session);
  if (userBranch) {
    return NextResponse.json({ detail: "Forbidden: Admin access only" }, { status: 403 });
  }
  try {
    const body = await req.json();
    const code = (body.code || "").trim().toUpperCase();
    if (!code) {
      return NextResponse.json({ detail: "កូដសាខា (Branch code) មិនអាចទទេបានទេ។" }, { status: 400 });
    }

    const payload = {
      code,
      province_kh: (body.province_kh || "").trim(),
      director_kh: (body.director_kh || "").trim(),
      director_latin: (body.director_latin || "").trim(),
      body_name_format: body.body_name_format === "latin" ? "latin" : "khmer",
      next_seq: parseInt(body.next_seq, 10) || 1,
      address_kh: (body.address_kh || "").trim(),
      address_en: (body.address_en || "").trim(),
      phone: (body.phone || "").trim(),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from("branches").upsert(payload).select().single();
    if (error) {
      return NextResponse.json({ detail: error.message }, { status: 400 });
    }
    await invalidateBranchesCache();
    return NextResponse.json(data);
  } catch (err: any) {
    return NextResponse.json({ detail: err.message }, { status: 500 });
  }
}
