import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { Branch } from "@/lib/shared";
import { TerminationFormPayload } from "@/lib/termination";
import { generateTerminationDocuments } from "@/lib/termination-engine";
import { getBranchByCode, invalidateContractsCache } from "@/lib/data";

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionUser();
    const userBranch = session ? await resolveUserBranch(session) : null;
    const body = await req.json();
    const payload: TerminationFormPayload = body;

    if (userBranch) {
      payload.branch_code = userBranch;
    }

    const branchData = await getBranchByCode(payload.branch_code || "PNPA");

    const branch: Branch = branchData || {
      code: payload.branch_code || "PNPA",
      province_kh: "ភ្នំពេញ",
      director_kh: "",
      director_latin: "NGUYEN TRONG TUAN ANH",
      body_name_format: "latin",
      next_seq: 1,
      next_contract_no: "PNPA001",
    };

    // Generate only selected documents
    const result = await generateTerminationDocuments(payload, branch);

    const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const doc02Base64 = result.doc02Buffer
      ? `data:${DOCX_MIME};base64,${result.doc02Buffer.toString("base64")}`
      : null;
    const doc03Base64 = result.doc03Buffer
      ? `data:${DOCX_MIME};base64,${result.doc03Buffer.toString("base64")}`
      : null;
    const doc04Base64 = result.doc04Buffer
      ? `data:${DOCX_MIME};base64,${result.doc04Buffer.toString("base64")}`
      : null;
    const doc04PdfBase64 = result.doc04PdfBuffer
      ? `data:application/pdf;base64,${result.doc04PdfBuffer.toString("base64")}`
      : null;
    const doc05Base64 = result.doc05Buffer
      ? `data:${DOCX_MIME};base64,${result.doc05Buffer.toString("base64")}`
      : null;
    const doc06Base64 = result.doc06Buffer
      ? `data:${DOCX_MIME};base64,${result.doc06Buffer.toString("base64")}`
      : null;
    const idCardPdfBase64 = result.idCardPdfBuffer
      ? `data:application/pdf;base64,${result.idCardPdfBuffer.toString("base64")}`
      : null;
    const zipBase64 = `data:application/zip;base64,${result.zipBuffer.toString("base64")}`;

    // Upload generated files to Supabase Storage if bucket exists
    try {
      if (result.doc02Buffer && result.doc02Filename) {
        await supabase.storage.from("contracts").upload(result.doc02Filename, result.doc02Buffer, {
          contentType: DOCX_MIME,
          upsert: true,
        });
      }
      if (result.doc03Buffer && result.doc03Filename) {
        await supabase.storage.from("contracts").upload(result.doc03Filename, result.doc03Buffer, {
          contentType: DOCX_MIME,
          upsert: true,
        });
      }
      if (result.doc04Buffer && result.doc04Filename) {
        await supabase.storage.from("contracts").upload(result.doc04Filename, result.doc04Buffer, {
          contentType: DOCX_MIME,
          upsert: true,
        });
      }
      if (result.doc05Buffer && result.doc05Filename) {
        await supabase.storage.from("contracts").upload(result.doc05Filename, result.doc05Buffer, {
          contentType: DOCX_MIME,
          upsert: true,
        });
      }
      if (result.doc06Buffer && result.doc06Filename) {
        await supabase.storage.from("contracts").upload(result.doc06Filename, result.doc06Buffer, {
          contentType: DOCX_MIME,
          upsert: true,
        });
      }
      if (result.idCardPdfBuffer && result.idCardPdfFilename) {
        await supabase.storage.from("contracts").upload(result.idCardPdfFilename, result.idCardPdfBuffer, {
          contentType: "application/pdf",
          upsert: true,
        });
      }
      await supabase.storage.from("contracts").upload(result.zipFilename, result.zipBuffer, {
        contentType: "application/zip",
        upsert: true,
      });
    } catch (storageErr) {
      console.warn("Storage upload warning (termination):", storageErr);
    }

    // Record termination in contracts table
    try {
      const { id_card_photos: _omitPhotos, ...payloadForDb } = result.normalizedPayload;
      const contractRecordPayload = {
        contract_no: result.normalizedPayload.agent_code,
        contract_date: result.normalizedPayload.termination_date,
        branch_code: branch.code,
        agent_id: payload.agent_id || null,
        agent_name_kh: result.normalizedPayload.agent_name,
        agent_name_latin: result.normalizedPayload.agent_name,
        agent_phone: result.normalizedPayload.phone,
        agent_id_number: result.normalizedPayload.id_no,
        template_type: "OLD", // Safe enum fallback
        eq_printer: result.normalizedPayload.printer_issued,
        eq_scale: result.normalizedPayload.scale_issued,
        eq_basket: result.normalizedPayload.basket_issued,
        eq_deposit_total: result.calc.issued_equip_total,
        fixed_deposit: Math.round(result.calc.base_security_deposit),
        docx_path: result.zipFilename,
        pdf_path: result.doc04PdfFilename || result.idCardPdfFilename || "",
        payload: {
          is_termination: true,
          contract_type: "withdraw_equipment",
          created_by: session?.username || null,
          created_by_name: session?.displayName || session?.username || null,
          selected_docs: result.selectedDocs,
          termination_payload: payloadForDb,
          termination_calc: result.calc,
          files: [
            result.doc02Filename ? { label: "Agent Termination Agreement (.docx)", path: result.doc02Filename } : null,
            result.doc03Filename ? { label: "Record of Tool & Equipment Withdraw (.docx)", path: result.doc03Filename } : null,
            result.doc04Filename ? { label: "Internal Assessment (.docx)", path: result.doc04Filename } : null,
            result.doc04PdfFilename ? { label: "Internal Assessment (.pdf)", path: result.doc04PdfFilename } : null,
            result.doc05Filename ? { label: "Final Deposit Settlement Agreement (.docx)", path: result.doc05Filename } : null,
            result.doc06Filename ? { label: "Statement (.docx)", path: result.doc06Filename } : null,
            result.idCardPdfFilename ? { label: "Agent ID Card (.pdf)", path: result.idCardPdfFilename } : null,
            result.zipFilename ? { label: "All Documents (.zip)", path: result.zipFilename } : null,
          ].filter(Boolean),
        },
        created_at: new Date().toISOString(),
      };
      await supabase.from("contracts").insert(contractRecordPayload);
      await invalidateContractsCache();
    } catch (dbErr) {
      console.warn("Database history record warning:", dbErr);
    }

    return NextResponse.json({
      status: "ok",
      selected_docs: result.selectedDocs,
      calc: result.calc,
      normalizedPayload: {
        ...result.normalizedPayload,
        id_card_photos: undefined,
      },
      doc02_base64: doc02Base64,
      doc02_filename: result.doc02Filename || null,
      doc03_base64: doc03Base64,
      doc03_filename: result.doc03Filename || null,
      doc04_base64: doc04Base64,
      doc04_filename: result.doc04Filename || null,
      doc04_pdf_base64: doc04PdfBase64,
      doc04_pdf_filename: result.doc04PdfFilename || null,
      doc05_base64: doc05Base64,
      doc05_filename: result.doc05Filename || null,
      doc06_base64: doc06Base64,
      doc06_filename: result.doc06Filename || null,
      id_card_pdf_base64: idCardPdfBase64,
      id_card_pdf_filename: result.idCardPdfFilename || null,
      zip_base64: zipBase64,
      zip_filename: result.zipFilename,
    });
  } catch (err: any) {
    console.error("Termination generation error:", err);
    return NextResponse.json({ detail: err.message }, { status: 500 });
  }
}
