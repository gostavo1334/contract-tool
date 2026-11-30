import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import {
  TerminationFormPayload,
  calculateTerminationFinancials,
  normalizeAgentCode,
  normalizeAgentName,
  normalizePhone,
  normalizeAddress,
} from "@/lib/termination";
import { Branch } from "@/lib/shared";

export async function POST(req: NextRequest) {
  try {
    const rawPayload: TerminationFormPayload = await req.json();

    const { data: branchData } = await supabase
      .from("branches")
      .select("*")
      .eq("code", (rawPayload.branch_code || "PNPA").toUpperCase())
      .maybeSingle();

    const branch = (branchData as Branch) || {
      code: rawPayload.branch_code || "PNPA",
      province_kh: "ភ្នំពេញ",
      director_kh: "",
      director_latin: "NGUYEN TRONG TUAN ANH",
      body_name_format: "latin",
      next_seq: 1,
      next_contract_no: "PNPA001",
    };

    const agentCode = normalizeAgentCode(rawPayload.agent_code);
    const agentName = normalizeAgentName(rawPayload.agent_name);
    const phone = normalizePhone(rawPayload.phone);
    const regAddress = normalizeAddress(rawPayload.reg_address, branch.code, branch.province_kh);
    const homeAddress = normalizeAddress(rawPayload.home_address, branch.code, branch.province_kh);

    const payload: TerminationFormPayload = {
      ...rawPayload,
      agent_code: agentCode,
      agent_name: agentName,
      phone: phone,
      reg_address: regAddress,
      home_address: homeAddress,
    };

    const calc = calculateTerminationFinancials(payload);

    return NextResponse.json({
      status: "ok",
      normalizedPayload: payload,
      calc,
      branch,
    });
  } catch (err: any) {
    return NextResponse.json({ detail: err.message }, { status: 500 });
  }
}
