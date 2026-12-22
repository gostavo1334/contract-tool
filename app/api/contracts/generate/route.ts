import { after, NextRequest, NextResponse } from "next/server";
import PizZip from "pizzip";
import { supabase } from "@/lib/supabase";
import { buildTemplateContext, renderDocxBuffer, convertDocxToPdf } from "@/lib/engine";
import { ContractFormPayload, Branch } from "@/lib/shared";
import { toLatinDigits } from "@/lib/khmer";
import { toLatinAddress } from "@/lib/gazetteer";
import {
  generateDepositReceiptPdf,
  generatePhotosPdf,
  generateSinglePhotoPdf,
  type UploadedPhotoPayload,
} from "@/lib/deposit-receipt";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import {
  getRawBranches,
  getRawSettingsMap,
  invalidateAgentsCache,
  invalidateBranchesCache,
  invalidateContractsCache,
} from "@/lib/data";

export async function POST(req: NextRequest) {
  try {
    const [session, body, allBranches, settingsMap] = await Promise.all([
      getSessionUser(),
      req.json(),
      getRawBranches(),
      getRawSettingsMap(),
    ]);

    const userBranch = session ? await resolveUserBranch(session) : null;
    const idCardPhotos: UploadedPhotoPayload[] = [];
    if (body.id_card_front_photo && typeof body.id_card_front_photo.dataUrl === "string") {
      idCardPhotos.push(body.id_card_front_photo);
    }
    if (body.id_card_back_photo && typeof body.id_card_back_photo.dataUrl === "string") {
      idCardPhotos.push(body.id_card_back_photo);
    }
    if (
      idCardPhotos.length === 0 &&
      body.id_card_photo &&
      typeof body.id_card_photo.dataUrl === "string"
    ) {
      idCardPhotos.push(body.id_card_photo);
    }
    const emoneyPhoto: UploadedPhotoPayload | null =
      body.emoney_account_photo && typeof body.emoney_account_photo.dataUrl === "string"
        ? body.emoney_account_photo
        : null;
    const {
      id_card_photo: _omitIdPhoto,
      id_card_front_photo: _omitIdFront,
      id_card_back_photo: _omitIdBack,
      emoney_account_photo: _omitEmoneyPhoto,
      ...cleanBody
    } = body;
    const payload: ContractFormPayload = cleanBody;
    if (userBranch) {
      payload.branch_code = userBranch;
    }
    const needPdf = Boolean(body.need_pdf);
    const pdfLang: "kh" | "en" | "both" =
      body.pdf_lang === "kh" || body.pdf_lang === "en" ? body.pdf_lang : "both";
    const clientZip = Boolean(body.client_zip);

    const requestedBranchCode = (payload.branch_code || "").trim().toUpperCase();
    const branch = allBranches.find((b) => b.code.toUpperCase() === requestedBranchCode);

    if (!branch) {
      return NextResponse.json(
        { detail: `រកមិនឃើញសាខា '${payload.branch_code}' ទេ។` },
        { status: 400 }
      );
    }

    // Build contexts & render DOCX buffers (templates are cached in memory)
    const preparedKh = buildTemplateContext({ ...payload, lang: "kh" }, branch, settingsMap);
    const preparedEn = buildTemplateContext({ ...payload, lang: "en" }, branch, settingsMap);
    const docxBufKh = renderDocxBuffer(preparedKh);
    const docxBufEn = renderDocxBuffer(preparedEn);

    // Run optional PDF conversions in parallel
    const [pdfBufKh, pdfBufEn] = await Promise.all([
      needPdf && (pdfLang === "kh" || pdfLang === "both")
        ? convertDocxToPdf(docxBufKh)
        : Promise.resolve(null),
      needPdf && (pdfLang === "en" || pdfLang === "both")
        ? convertDocxToPdf(docxBufEn)
        : Promise.resolve(null),
    ]);

    const contractNo = preparedKh.context.contract_no;
    const latinSlug = (preparedKh.context.agent_name_latin || "Agent").replace(/[^A-Za-z0-9]+/g, "_");

    const docxFilenameKh = `${preparedKh.template_type}_${contractNo}_${latinSlug}_KH.docx`;
    const pdfFilenameKh = `${preparedKh.template_type}_${contractNo}_${latinSlug}_KH.pdf`;
    const docxFilenameEn = `${preparedEn.template_type}_${contractNo}_${latinSlug}_EN.docx`;
    const pdfFilenameEn = `${preparedEn.template_type}_${contractNo}_${latinSlug}_EN.pdf`;
    const zipFilename = `${preparedKh.template_type}_${contractNo}_${latinSlug}_KH_EN.zip`;

    const docxPath = docxFilenameKh;
    const pdfPath = pdfBufKh ? pdfFilenameKh : "";

    // Generate Deposit Receipt PDF (for NEW Agent Contract) & uploaded photo PDFs (ID Card, eMoney Account)
    let depositReceiptPdfBuf: Buffer | null = null;
    let depositReceiptPdfFilename: string | null = null;
    if (preparedKh.template_type === "NEW") {
      const latinAddr = toLatinAddress({
        house_no: payload.house_no,
        street: payload.street,
        village: payload.village,
        commune: payload.commune,
        district: payload.district,
        province: payload.province,
        address_full: preparedKh.address_full,
      });
      const acctParts = [
        (preparedKh.context.bank_name || "").trim(),
        toLatinDigits(payload.bank_account_no || "").trim(),
      ].filter(Boolean);
      depositReceiptPdfBuf = generateDepositReceiptPdf({
        contractNo,
        contractDate: preparedKh.date_info.ddmmyyyy,
        agentName: preparedKh.context.agent_name_latin || preparedKh.context.agent_name_kh || "",
        idNumber: toLatinDigits(payload.id_number || ""),
        account: acctParts.join(" - "),
        address: latinAddr || preparedKh.address_full || "",
        fixedDeposit: preparedKh.fixed_deposit,
        equipmentDeposit: preparedKh.eq_deposit_total,
      });
      depositReceiptPdfFilename = `Deposit_Receipt_${contractNo}_${latinSlug}.pdf`;
    }

    let idCardPdfBuf: Buffer | null = null;
    let idCardPdfFilename: string | null = null;
    if (idCardPhotos.length > 0) {
      idCardPdfBuf = generatePhotosPdf(idCardPhotos);
      idCardPdfFilename = `ID_Card_${contractNo}_${latinSlug}.pdf`;
    }

    let emoneyPdfBuf: Buffer | null = null;
    let emoneyPdfFilename: string | null = null;
    if (emoneyPhoto?.dataUrl) {
      emoneyPdfBuf = generateSinglePhotoPdf(emoneyPhoto);
      emoneyPdfFilename = `Transaction_Emoney_${contractNo}_${latinSlug}.pdf`;
    }

    // Upload files to Supabase Storage in the background after sending the response
    after(async () => {
      try {
        const uploads: Promise<unknown>[] = [
          supabase.storage.from("contracts").upload(docxFilenameKh, docxBufKh, {
            contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            upsert: true,
          }),
          supabase.storage.from("contracts").upload(docxFilenameEn, docxBufEn, {
            contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            upsert: true,
          }),
        ];
        if (pdfBufKh) {
          uploads.push(
            supabase.storage.from("contracts").upload(pdfFilenameKh, pdfBufKh, {
              contentType: "application/pdf",
              upsert: true,
            })
          );
        }
        if (pdfBufEn) {
          uploads.push(
            supabase.storage.from("contracts").upload(pdfFilenameEn, pdfBufEn, {
              contentType: "application/pdf",
              upsert: true,
            })
          );
        }
        if (depositReceiptPdfBuf && depositReceiptPdfFilename) {
          uploads.push(
            supabase.storage.from("contracts").upload(depositReceiptPdfFilename, depositReceiptPdfBuf, {
              contentType: "application/pdf",
              upsert: true,
            })
          );
        }
        if (idCardPdfBuf && idCardPdfFilename) {
          uploads.push(
            supabase.storage.from("contracts").upload(idCardPdfFilename, idCardPdfBuf, {
              contentType: "application/pdf",
              upsert: true,
            })
          );
        }
        if (emoneyPdfBuf && emoneyPdfFilename) {
          uploads.push(
            supabase.storage.from("contracts").upload(emoneyPdfFilename, emoneyPdfBuf, {
              contentType: "application/pdf",
              upsert: true,
            })
          );
        }
        await Promise.allSettled(uploads);
      } catch (storageErr) {
        console.warn("Storage upload warning:", storageErr);
      }
    });

    // Save/update agent in database
    const nowIso = new Date().toISOString();
    const agentPayload: any = {
      agent_code: contractNo,
      branch_code: branch.code,
      name_kh: preparedKh.context.agent_name_kh,
      name_latin: preparedKh.context.agent_name_latin,
      id_number: toLatinDigits(payload.id_number),
      id_number_norm: toLatinDigits(payload.id_number),
      phone: toLatinDigits(payload.phone),
      phone_norm: toLatinDigits(payload.phone),
      email: payload.email,
      house_no: payload.house_no,
      street: payload.street,
      village: payload.village,
      commune: payload.commune,
      district: payload.district,
      province: payload.province,
      address_full: preparedKh.address_full,
      bank_name: preparedKh.context.bank_name,
      bank_account_name: preparedKh.context.bank_account_name,
      bank_account_no: toLatinDigits(payload.bank_account_no),
      company_name: payload.company_name,
      company_law: payload.company_law,
      company_reg_no: payload.company_reg_no,
      company_reg_date: payload.company_reg_date,
      company_tax_no: payload.company_tax_no,
      company_address: payload.company_address,
      updated_at: nowIso,
    };

    let savedAgent: any = null;
    if (payload.agent_id) {
      const { data: existingById } = await supabase
        .from("agents")
        .select("sign_date")
        .eq("id", payload.agent_id)
        .maybeSingle();
      if (!existingById?.sign_date) {
        agentPayload.sign_date = preparedKh.date_info.ddmmyyyy;
      }
      const { data } = await supabase
        .from("agents")
        .update(agentPayload)
        .eq("id", payload.agent_id)
        .select()
        .single();
      savedAgent = data;
    } else {
      const { data: existCode } = await supabase
        .from("agents")
        .select("id, sign_date")
        .eq("agent_code", contractNo)
        .maybeSingle();
      if (existCode) {
        if (!existCode.sign_date) {
          agentPayload.sign_date = preparedKh.date_info.ddmmyyyy;
        }
        const { data } = await supabase
          .from("agents")
          .update(agentPayload)
          .eq("id", existCode.id)
          .select()
          .single();
        savedAgent = data;
      } else {
        agentPayload.sign_date = preparedKh.date_info.ddmmyyyy;
        agentPayload.created_at = nowIso;
        const { data } = await supabase.from("agents").insert(agentPayload).select().single();
        savedAgent = data;
      }
    }

    // Record contract history & advance branch sequence in parallel
    const contractPayload = {
      contract_no: contractNo,
      contract_date: preparedKh.date_info.ddmmyyyy,
      branch_code: branch.code,
      agent_id: savedAgent?.id || null,
      agent_name_kh: preparedKh.context.agent_name_kh,
      agent_name_latin: preparedKh.context.agent_name_latin,
      agent_phone: toLatinDigits(payload.phone),
      agent_id_number: toLatinDigits(payload.id_number),
      template_type: preparedKh.template_type,
      eq_printer: preparedKh.eq_printer_bool,
      eq_scale: preparedKh.eq_scale_bool,
      eq_basket: preparedKh.eq_basket_bool,
      eq_deposit_total: preparedKh.eq_deposit_total,
      fixed_deposit: preparedKh.fixed_deposit,
      docx_path: docxPath,
      pdf_path: pdfPath,
      payload: {
        ...payload,
        contract_type: "agent_contract",
        created_by: session?.username || null,
        created_by_name: session?.displayName || session?.username || null,
        files: [
          { label: "Contract (Khmer .docx)", path: docxFilenameKh },
          pdfBufKh ? { label: "Contract (Khmer .pdf)", path: pdfFilenameKh } : null,
          { label: "Contract (English .docx)", path: docxFilenameEn },
          pdfBufEn ? { label: "Contract (English .pdf)", path: pdfFilenameEn } : null,
          depositReceiptPdfFilename
            ? { label: "Deposit Receipt (.pdf)", path: depositReceiptPdfFilename }
            : null,
          idCardPdfFilename ? { label: "ID Card (.pdf)", path: idCardPdfFilename } : null,
          emoneyPdfFilename ? { label: "Transaction Emoney (.pdf)", path: emoneyPdfFilename } : null,
        ].filter(Boolean),
      },
      created_at: nowIso,
    };

    let bumpedNextSeq: number | null = null;
    const cnoNorm = toLatinDigits(contractNo).toUpperCase();
    if (cnoNorm.startsWith(branch.code.toUpperCase())) {
      const suffix = cnoNorm.slice(branch.code.length);
      const match = suffix.match(/^(\d+)/);
      if (match) {
        const usedSeq = parseInt(match[1], 10);
        bumpedNextSeq = Math.max(branch.next_seq || 1, usedSeq + 1);
      }
    }

    const [contractInsertRes] = await Promise.all([
      supabase.from("contracts").insert(contractPayload).select().single(),
      bumpedNextSeq !== null
        ? Promise.resolve(
            supabase.rpc("bump_branch_seq", { p_code: branch.code, p_next: bumpedNextSeq })
          ).catch((seqErr) => {
            console.warn("bump_branch_seq warning:", seqErr);
          })
        : Promise.resolve(),
    ]);

    const contractRecord = contractInsertRes.data;

    // Invalidate Redis/memory caches (fast O(1) ops)
    await Promise.all([
      invalidateAgentsCache(),
      invalidateContractsCache(),
      invalidateBranchesCache(),
    ]);

    // Compute updated branch list locally (avoids an extra Supabase roundtrip)
    const updatedBranches: Branch[] = allBranches.map((b) => {
      if (b.code.toUpperCase() === branch.code.toUpperCase() && bumpedNextSeq !== null) {
        const nextSeq = Math.max(b.next_seq || 1, bumpedNextSeq);
        return {
          ...b,
          next_seq: nextSeq,
          next_contract_no: `${b.code.toUpperCase()}${String(nextSeq).padStart(3, "0")}`,
        };
      }
      return b;
    });

    const docxBase64Kh = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${docxBufKh.toString("base64")}`;
    const pdfBase64Kh = pdfBufKh ? `data:application/pdf;base64,${pdfBufKh.toString("base64")}` : null;
    const docxBase64En = `data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,${docxBufEn.toString("base64")}`;
    const pdfBase64En = pdfBufEn ? `data:application/pdf;base64,${pdfBufEn.toString("base64")}` : null;
    const depositReceiptPdfBase64 = depositReceiptPdfBuf
      ? `data:application/pdf;base64,${depositReceiptPdfBuf.toString("base64")}`
      : null;
    const idCardPdfBase64 = idCardPdfBuf
      ? `data:application/pdf;base64,${idCardPdfBuf.toString("base64")}`
      : null;
    const emoneyPdfBase64 = emoneyPdfBuf
      ? `data:application/pdf;base64,${emoneyPdfBuf.toString("base64")}`
      : null;

    // When the client builds the ZIP locally (`client_zip: true`), skip sending
    // ~33MB of duplicate base64 (`zip_base64`, `docx_base64`, `pdf_base64`).
    let zipBase64: string | null = null;
    if (!clientZip) {
      const zip = new PizZip();
      zip.file(docxFilenameKh, docxBufKh);
      zip.file(docxFilenameEn, docxBufEn);
      if (depositReceiptPdfBuf && depositReceiptPdfFilename) {
        zip.file(depositReceiptPdfFilename, depositReceiptPdfBuf);
      }
      if (idCardPdfBuf && idCardPdfFilename) {
        zip.file(idCardPdfFilename, idCardPdfBuf);
      }
      if (emoneyPdfBuf && emoneyPdfFilename) {
        zip.file(emoneyPdfFilename, emoneyPdfBuf);
      }
      const zipBuf = zip.generate({ type: "nodebuffer", compression: "STORE" });
      zipBase64 = `data:application/zip;base64,${zipBuf.toString("base64")}`;
    }

    return NextResponse.json({
      status: "ok",
      agent: savedAgent,
      contract: contractRecord,
      branches: updatedBranches,
      docx_base64_kh: docxBase64Kh,
      docx_filename_kh: docxFilenameKh,
      pdf_base64_kh: pdfBase64Kh,
      pdf_filename_kh: pdfFilenameKh,
      docx_base64_en: docxBase64En,
      docx_filename_en: docxFilenameEn,
      pdf_base64_en: pdfBase64En,
      pdf_filename_en: pdfFilenameEn,
      deposit_receipt_pdf_base64: depositReceiptPdfBase64,
      deposit_receipt_pdf_filename: depositReceiptPdfFilename,
      id_card_pdf_base64: idCardPdfBase64,
      id_card_pdf_filename: idCardPdfFilename,
      emoney_pdf_base64: emoneyPdfBase64,
      emoney_pdf_filename: emoneyPdfFilename,
      zip_base64: zipBase64,
      zip_filename: zipFilename,
      // Keep compatibility keys only for legacy callers that don't set client_zip
      ...(clientZip
        ? {}
        : {
            docx_base64: docxBase64Kh,
            docx_filename: docxFilenameKh,
            pdf_base64: pdfBase64Kh,
            pdf_filename: pdfFilenameKh,
          }),
      context: preparedKh.context,
      context_kh: preparedKh.context,
      context_en: preparedEn.context,
      eq_deposit_total: preparedKh.eq_deposit_total,
      fixed_deposit: preparedKh.fixed_deposit,
    });
  } catch (err: any) {
    return NextResponse.json({ detail: err.message }, { status: 500 });
  }
}
