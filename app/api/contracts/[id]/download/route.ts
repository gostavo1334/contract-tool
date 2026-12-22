import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";

function collectAllowedPaths(record: any): Set<string> {
  const allowed = new Set<string>();
  if (typeof record.docx_path === "string" && record.docx_path.trim()) {
    allowed.add(record.docx_path.trim());
  }
  if (typeof record.pdf_path === "string" && record.pdf_path.trim()) {
    allowed.add(record.pdf_path.trim());
  }
  const files = record?.payload?.files;
  if (Array.isArray(files)) {
    for (const f of files) {
      if (f && typeof f.path === "string" && f.path.trim()) {
        allowed.add(f.path.trim());
      }
    }
  }
  return allowed;
}

export async function GET(
  req: NextRequest,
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

  const fileParam = (req.nextUrl.searchParams.get("file") || "").trim();
  if (!fileParam || fileParam.includes("..") || fileParam.includes("/") || fileParam.includes("\\")) {
    return NextResponse.json({ detail: "Invalid file path" }, { status: 400 });
  }

  const userBranch = await resolveUserBranch(session);
  const { data: record, error } = await supabase
    .from("contracts")
    .select("*")
    .eq("id", numericId)
    .maybeSingle();

  if (error || !record) {
    return NextResponse.json({ detail: "Contract not found" }, { status: 404 });
  }

  if (
    userBranch &&
    (record.branch_code || "").toUpperCase() !== userBranch.toUpperCase()
  ) {
    return NextResponse.json({ detail: "Forbidden" }, { status: 403 });
  }

  const allowed = collectAllowedPaths(record);
  if (!allowed.has(fileParam)) {
    return NextResponse.json({ detail: "File does not belong to this contract" }, { status: 403 });
  }

  const { data: blob, error: dlErr } = await supabase.storage
    .from("contracts")
    .download(fileParam);

  if (dlErr || !blob) {
    return NextResponse.json(
      { detail: "File not found in storage (may have been generated before storage sync)." },
      { status: 404 }
    );
  }

  const lower = fileParam.toLowerCase();
  const contentType = lower.endsWith(".pdf")
    ? "application/pdf"
    : lower.endsWith(".zip")
    ? "application/zip"
    : lower.endsWith(".xlsx")
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  const arrayBuffer = await blob.arrayBuffer();
  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${fileParam.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
