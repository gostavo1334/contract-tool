import fs from "fs";
import path from "path";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import {
  Branch,
  KHMER_TO_ENGLISH_PROVINCE,
  getBranchShortCode,
  getBranchContact,
} from "./shared";
import { toLatinAddress } from "./gazetteer";
import {
  ALL_TERMINATION_DOCS,
  TerminationDocKey,
  TerminationFormPayload,
  TerminationCalculationResult,
  TerminationPhotoItem,
  calculateTerminationFinancials,
  money_words,
  normalizeAgentCode,
  normalizeAgentName,
  normalizePhone,
  normalizeAddress,
  parseTerminationDateParts,
} from "./termination";
import { convertDocxToPdf } from "./engine";
import { getTemplateBuffer } from "./cache";

const TEMPLATES_DIR = path.join(process.cwd(), "templates");

export interface RenderedTerminationDocs {
  selectedDocs: TerminationDocKey[];
  calc: TerminationCalculationResult;
  normalizedPayload: TerminationFormPayload;
  doc02Buffer?: Buffer;
  doc02Filename?: string;
  doc03Buffer?: Buffer;
  doc03Filename?: string;
  doc04Buffer?: Buffer;
  doc04Filename?: string;
  doc04PdfBuffer?: Buffer;
  doc04PdfFilename?: string;
  doc05Buffer?: Buffer;
  doc05Filename?: string;
  doc06Buffer?: Buffer;
  doc06Filename?: string;
  staReportBuffer?: Buffer;
  staReportFilename?: string;
  idCardPdfBuffer?: Buffer;
  idCardPdfFilename?: string;
  zipBuffer: Buffer;
  zipFilename: string;
  contexts: {
    doc02: Record<string, any>;
    doc03: Record<string, any>;
    doc04: Record<string, any>;
    doc05: Record<string, any>;
    doc06: Record<string, any>;
  };
}

/**
 * Fallback A4 PDF generator for Internal Assessment (Doc 04) for Voffice signing
 * when LibreOffice / external PDF converter is unavailable.
 */
function generateInternalAssessmentFallbackPdf(ctx: Record<string, any>): Buffer {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = 210;

  // Try to embed Metfone logo
  try {
    const logoPath = path.join(process.cwd(), "public", "logo.png");
    if (fs.existsSync(logoPath)) {
      const logoB64 = fs.readFileSync(logoPath).toString("base64");
      doc.addImage(`data:image/png;base64,${logoB64}`, "PNG", 22, 16, 44, 14);
    }
  } catch {
    // ignore logo load failure
  }

  doc.setFont("times", "bold");
  doc.setFontSize(11);
  doc.text("KINGDOM OF CAMBODIA", 150, 20, { align: "center" });
  doc.text("NATION - RELIGION - KING", 150, 26, { align: "center" });

  doc.setFontSize(10.5);
  doc.text("VIETTEL (CAMBODIA) PTE. LTD.", 46, 36, { align: "center" });
  doc.text(`METFONE ${ctx.branch_upper} BRANCH`, 46, 42, { align: "center" });

  doc.setFont("times", "normal");
  doc.setFontSize(10.5);
  doc.text(
    `${ctx.branch_name}, Date ${ctx.doc_day} Month ${ctx.doc_month} Year ${ctx.doc_year}`,
    150,
    42,
    { align: "center" }
  );

  // Title
  doc.setFont("times", "bold");
  doc.setFontSize(12.5);
  doc.text("INTERNAL ASSESSMENT OF OUTSTANDING LIABILITIES & DAMAGE", pageW / 2, 58, {
    align: "center",
  });

  // 1. Agent Info
  let y = 70;
  doc.setFontSize(11);
  doc.text("1. Agent Information:", 20, y);
  y += 7;
  doc.setFont("times", "normal");
  doc.text(`•  Agent Name: ${ctx.agent_name || "-"}`, 26, y);
  y += 6;
  doc.text(`•  Agent Code: ${ctx.agent_code || "-"}`, 26, y);
  y += 6;
  const locLines = doc.splitTextToSize(`•  Location: ${ctx.reg_address || "-"}`, 160);
  doc.text(locLines, 26, y);
  y += locLines.length * 5.5 + 4;

  // 2. Table
  doc.setFont("times", "bold");
  doc.text("2. Summary of Internal Department Assessments:", 20, y);
  y += 5;

  const colX = [20, 35, 112, 160, 190]; // No, Desc, Dept, Amount
  const drawRow = (
    topY: number,
    rowH: number,
    cells: string[],
    isBold = false,
    isHeader = false
  ) => {
    doc.setDrawColor(40, 40, 40);
    doc.setLineWidth(0.25);
    doc.rect(colX[0], topY, colX[4] - colX[0], rowH);
    for (let i = 1; i < 4; i++) {
      doc.line(colX[i], topY, colX[i], topY + rowH);
    }
    doc.setFont("times", isBold || isHeader ? "bold" : "normal");
    doc.setFontSize(10);
    // Col 0: center
    doc.text(cells[0], (colX[0] + colX[1]) / 2, topY + rowH / 2 + 1.5, { align: "center" });
    // Col 1: left or center if header
    if (isHeader) {
      doc.text(cells[1], (colX[1] + colX[2]) / 2, topY + rowH / 2 + 1.5, { align: "center" });
      doc.text(cells[2], (colX[2] + colX[3]) / 2, topY + rowH / 2 + 1.5, { align: "center" });
      doc.text(cells[3], (colX[3] + colX[4]) / 2, topY + rowH / 2 + 1.5, { align: "center" });
    } else {
      doc.text(cells[1], colX[1] + 2.5, topY + rowH / 2 + 1.5);
      doc.text(cells[2], colX[2] + 2.5, topY + rowH / 2 + 1.5);
      doc.text(cells[3], colX[4] - 2.5, topY + rowH / 2 + 1.5, { align: "right" });
    }
  };

  drawRow(y, 11, ["No.", "Assessment Item / Description", "Assessing Department", "Amount (USD)"], true, true);
  y += 11;

  const rows = [
    ["1", "Unpaid AR / Outstanding Sales Invoices", "Finance Department", `$ ${ctx.ass_ar}`],
    ["2", "Inventory Loss & Shortage Value", "General Planning Dept.", `$ ${ctx.ass_inventory}`],
    ["3", "Damaged Goods & Compensation Cost", "Operation Department", `$ ${ctx.ass_damaged}`],
    ["4", "Contractual Breach Fines / Penalties", "Business Department", `$ ${ctx.ass_penalty}`],
  ];
  for (const r of rows) {
    drawRow(y, 10, r, false, false);
    y += 10;
  }

  // Total row
  doc.setDrawColor(40, 40, 40);
  doc.rect(colX[0], y, colX[4] - colX[0], 11);
  doc.line(colX[1], y, colX[1], y + 11);
  doc.line(colX[3], y, colX[3], y + 11);
  doc.setFont("times", "bold");
  doc.setFontSize(10);
  doc.text("TOTAL", (colX[0] + colX[1]) / 2, y + 7, { align: "center" });
  doc.text("TOTAL INTERNAL DEDUCTION CLAIM", (colX[1] + colX[3]) / 2, y + 7, { align: "center" });
  doc.text(`$ ${ctx.ass_total}`, colX[4] - 2.5, y + 7, { align: "right" });
  y += 19;

  // Amount in words
  doc.setFont("times", "italic");
  doc.setFontSize(10.5);
  const wordsLines = doc.splitTextToSize(`(Total amount in words: ${ctx.ass_total_words} USD)`, 170);
  doc.text(wordsLines, 20, y);
  y += wordsLines.length * 6 + 14;

  // Signature block
  doc.setFont("times", "bold");
  doc.setFontSize(10.5);
  doc.text("FINANCE", 42, y, { align: "center" });
  doc.text("DEPARTMENT", 42, y + 5, { align: "center" });

  doc.text("METFONE EXPRESS", 105, y, { align: "center" });
  doc.text("CENTER", 105, y + 5, { align: "center" });

  doc.text(String(ctx.signer_title_upper || "BRANCH DIRECTOR"), 168, y, { align: "center" });

  doc.setFont("times", "normal");
  doc.text(String(ctx.signer_name || ""), 168, y + 32, { align: "center" });

  return Buffer.from(doc.output("arraybuffer"));
}

/**
 * Generates an A4 PDF containing the uploaded ID Card photo(s), one photo per page.
 */
export function generateIdCardPdf(photos: TerminationPhotoItem[]): Buffer {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = 210;
  const pageH = 297;
  const margin = 10;
  const maxW = pageW - margin * 2;
  const maxH = pageH - margin * 2;

  photos.forEach((photo, idx) => {
    if (idx > 0) doc.addPage("a4", "portrait");

    const dataUrl = photo.dataUrl || "";
    const isPng = dataUrl.startsWith("data:image/png");
    const format = isPng ? "PNG" : "JPEG";

    const origW = photo.width && photo.width > 0 ? photo.width : 1000;
    const origH = photo.height && photo.height > 0 ? photo.height : 1400;
    const ratio = Math.min(maxW / origW, maxH / origH);
    const drawW = origW * ratio;
    const drawH = origH * ratio;
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    doc.addImage(dataUrl, format, x, y, drawW, drawH);
  });

  return Buffer.from(doc.output("arraybuffer"));
}

function getTemplatePath(filename: string): string {
  const p1 = path.join(process.cwd(), "templates", filename);
  if (fs.existsSync(p1)) return p1;
  const p2 = path.join(process.cwd(), "web", "templates", filename);
  if (fs.existsSync(p2)) return p2;
  const p3 = path.join(process.cwd(), "..", "templates", filename);
  if (fs.existsSync(p3)) return p3;
  throw new Error(`Template not found: ${filename}`);
}

function renderSingleDocx(templateFilename: string, data: Record<string, any>): Buffer {
  const content = getTemplateBuffer(templateFilename);
  const zip = new PizZip(content);
  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{{", end: "}}" },
  });
  doc.render(data);
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
}

/**
 * Generate Supplemental Batch STA Report (Excel spreadsheet)
 */
export async function generateStaReport(
  payload: TerminationFormPayload,
  calc: TerminationCalculationResult,
  branch: Branch
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Metfone Express Termination Engine";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("STA Termination Summary");

  // Title block
  sheet.mergeCells("A1:G1");
  const titleCell = sheet.getCell("A1");
  titleCell.value = "METFONE EXPRESS - AGENT TERMINATION & SETTLEMENT AUDIT REPORT (STA)";
  titleCell.font = { name: "Arial", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE2424A" }, // #E2424A
  };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 36;

  sheet.mergeCells("A2:G2");
  const subCell = sheet.getCell("A2");
  const branchShort = getBranchShortCode(branch.code);
  const reasonSuffix = payload.termination_reason ? ` | Reason: ${payload.termination_reason}` : "";
  subCell.value = `Audit Reference: STA-MEC-${branchShort}-${payload.agent_code} | Date: ${payload.termination_date} | Branch: ${branch.province_kh || branch.code}${reasonSuffix}`;
  subCell.font = { name: "Arial", size: 10, italic: true };
  subCell.alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(2).height = 20;

  // Header row
  const headers = [
    "Item / Category",
    "Description / Details",
    "Condition / Status",
    "Initial Value ($)",
    "Deduction ($)",
    "Net Balance ($)",
    "Notes & Compliance",
  ];
  const headerRow = sheet.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF333333" },
    };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });

  // Data rows
  const rows = [
    [
      "Base Deposit",
      "Cash Security Deposit held at signup",
      "Held in Trust",
      payload.base_security_deposit.toFixed(2),
      "0.00",
      payload.base_security_deposit.toFixed(2),
      "Subject to offset",
    ],
    [
      "Tool: Printer",
      "Xprinter thermal barcode printer",
      payload.printer_issued ? payload.printer_condition : "Not Issued",
      payload.printer_issued ? "150.00" : "0.00",
      payload.printer_deduction.toFixed(2),
      (payload.printer_issued ? 150 - payload.printer_deduction : 0).toFixed(2),
      "Handover checked",
    ],
    [
      "Tool: Scale",
      "30 kg mechanical parcel scale",
      payload.scale_issued ? payload.scale_condition : "Not Issued",
      payload.scale_issued ? "65.00" : "0.00",
      payload.scale_deduction.toFixed(2),
      (payload.scale_issued ? 65 - payload.scale_deduction : 0).toFixed(2),
      "Handover checked",
    ],
    [
      "Tool: Basket",
      "Metfone plastic delivery basket",
      payload.basket_issued ? payload.basket_condition : "Not Issued",
      payload.basket_issued ? "35.00" : "0.00",
      payload.basket_deduction.toFixed(2),
      (payload.basket_issued ? 35 - payload.basket_deduction : 0).toFixed(2),
      "Handover checked",
    ],
    [
      "Accounts Receivable",
      "Unpaid COD / Courier freight invoices",
      "Audited AR",
      "-",
      calc.ded_ar.toFixed(2),
      `-${calc.ded_ar.toFixed(2)}`,
      "Direct deduction",
    ],
    [
      "Lost Goods",
      "Parcels lost in transit / warehouse",
      "Audited Shortage",
      "-",
      calc.ass_inventory.toFixed(2),
      `-${calc.ass_inventory.toFixed(2)}`,
      "Direct deduction",
    ],
    [
      "Damaged Shipments",
      "Customer compensation claims for damage",
      "Audited Damage",
      "-",
      calc.ass_damaged.toFixed(2),
      `-${calc.ass_damaged.toFixed(2)}`,
      "Direct deduction",
    ],
    [
      "Contract Penalty",
      "Operational penalties / service breach",
      "Audited Penalty",
      "-",
      calc.ass_penalty.toFixed(2),
      `-${calc.ass_penalty.toFixed(2)}`,
      "Direct deduction",
    ],
  ];

  rows.forEach((r) => {
    const row = sheet.addRow(r);
    row.height = 20;
    row.getCell(1).alignment = { horizontal: "left", vertical: "middle" };
    row.getCell(2).alignment = { horizontal: "left", vertical: "middle" };
    row.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
    row.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(5).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(6).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(7).alignment = { horizontal: "left", vertical: "middle" };
  });

  // Summary row
  sheet.addRow([]);
  const summaryRow = sheet.addRow([
    "FINAL RECONCILIATION",
    `Total Deposit: $${calc.initial_deposit.toFixed(2)} | Total Deductions: $${calc.ded_total.toFixed(2)}`,
    "NET REFUND",
    calc.initial_deposit.toFixed(2),
    calc.ded_total.toFixed(2),
    calc.net_refund.toFixed(2),
    calc.net_words,
  ]);
  summaryRow.height = 26;
  summaryRow.eachCell((cell) => {
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFE2424A" } };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFFF0F1" },
    };
  });

  // Adjust column widths
  sheet.getColumn(1).width = 20;
  sheet.getColumn(2).width = 40;
  sheet.getColumn(3).width = 18;
  sheet.getColumn(4).width = 16;
  sheet.getColumn(5).width = 16;
  sheet.getColumn(6).width = 16;
  sheet.getColumn(7).width = 30;

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/**
 * Main engine function to generate all 4 termination documents + STA report + ZIP bundle
 */
export async function generateTerminationDocuments(
  rawPayload: TerminationFormPayload,
  branch: Branch
): Promise<RenderedTerminationDocs> {
  // 1. Normalize fields according to Section 5 (always Latin for Party B addresses)
  const agentCode = normalizeAgentCode(rawPayload.agent_code);
  const agentName = normalizeAgentName(rawPayload.agent_name);
  const phone = normalizePhone(rawPayload.phone);
  const normalizeToLatinAddr = (raw: string) => {
    const trimmed = (raw || "").trim();
    if (!trimmed) return "";
    if (/[\u1780-\u17FF]/.test(trimmed)) {
      return toLatinAddress({ address_full: trimmed, province: branch.province_kh });
    }
    return normalizeAddress(trimmed, branch.code, branch.province_kh);
  };
  const regAddress = normalizeToLatinAddr(rawPayload.reg_address);
  const homeAddress = normalizeToLatinAddr(rawPayload.home_address);

  const payload: TerminationFormPayload = {
    ...rawPayload,
    agent_code: agentCode,
    agent_name: agentName,
    phone: phone,
    reg_address: regAddress,
    home_address: homeAddress,
  };

  // 2. Calculate financials (Section 3)
  const calc = calculateTerminationFinancials(payload);

  // 3. Resolve Signers, Branch details, and Date Parts
  const isSelectiveMode =
    Array.isArray(payload.selected_docs) && payload.selected_docs.length > 0;
  const selectedDocs: TerminationDocKey[] = isSelectiveMode
    ? payload.selected_docs!.filter((d): d is TerminationDocKey =>
        ALL_TERMINATION_DOCS.includes(d as TerminationDocKey)
      )
    : ["doc02", "doc03", "doc04", "doc05"];

  const branchDirectorName = (branch.director_latin || branch.director_kh || "Branch Director").trim();
  const branchProvinceEn =
    KHMER_TO_ENGLISH_PROVINCE[(branch.province_kh || "").trim()] ||
    branch.province_kh ||
    branch.code;
  const branchUpper = branchProvinceEn.toUpperCase();
  const branchShort = getBranchShortCode(branch.code);
  const defaultBranchContact = getBranchContact(branch);
  const branchAddress =
    (branch.address_en || "").trim() ||
    (payload.branch_address || "").trim() ||
    defaultBranchContact.address;
  const branchPhone =
    (branch.phone || "").trim() ||
    (payload.branch_phone || "").trim() ||
    defaultBranchContact.phone;

  const dateParts = parseTerminationDateParts(payload.termination_date);
  const partyARep02 = `Mr. ${branchDirectorName}, Branch Director of ${branchProvinceEn}`;

  // Documents 03, 04, 05 follow case parameter signer: either VGD or Branch Director
  const isVgd = payload.signer === "VGD";
  const signerName = isVgd
    ? (payload.vgd_name || "Nguyen Hoang Trung").trim()
    : branchDirectorName;
  const signerTitle = isVgd
    ? (payload.vgd_title || "Vice General Director").trim()
    : `Branch Director of ${branchProvinceEn}`;
  const signerShortTitle = isVgd
    ? (payload.vgd_title || "Vice General Director").trim()
    : "Branch Director";
  const partyARepOther = `Mr. ${signerName}, ${signerTitle}`;

  const agentTitle = payload.agent_title || "Mr.";
  const handoverDate = (payload.handover_date || payload.contract_date || payload.termination_date || "").trim();
  const terminationReasonText = (payload.termination_reason || "Agent voluntarily resigns").trim();

  // Staff who withdraws equipment (Doc 03)
  const staffName = (payload.staff_name || "").trim() || "........................";
  const staffPosition = (payload.staff_position || "").trim() || "........................";
  const staffIdNo = (payload.staff_id_no || "").trim() || "........................";
  const staffIdDate = (payload.staff_id_date || "").trim() || "........................";

  // 4. Build Document 02 Context (Termination Agreement)
  // In Withdraw Equipment mode, "made on {{termination_date}}" follows Sign Date (contract_date)
  const doc02EffectiveDate = isSelectiveMode
    ? (payload.contract_date || "").trim() || payload.termination_date
    : payload.termination_date;

  const ctx02 = {
    branch_upper: branchUpper,
    branch_name: branchProvinceEn,
    branch_short: branchShort,
    doc_day: dateParts.day,
    doc_month: dateParts.month,
    doc_month_name: dateParts.monthName,
    doc_year: dateParts.year,
    agent_code: agentCode,
    termination_date: doc02EffectiveDate,
    contract_date: payload.contract_date,
    termination_reason: terminationReasonText,
    party_a_rep: partyARep02, // strictly Branch Director
    director_name: branchDirectorName,
    agent_title: agentTitle,
    agent_name: agentName,
    id_no: payload.id_no,
    id_date: payload.id_date,
    phone: phone,
    reg_address: regAddress,
    home_address: homeAddress,
    bank_name: payload.bank_name || "eMoney",
    account_name: payload.account_name || agentName,
    account_no: payload.account_no,
  };

  // 5. Build Document 03 Context (Tool Withdraw)
  const formatToolCondition = (cond: string) => {
    switch (cond) {
      case "NEW": return "Good / New";
      case "OLD": return "Used / Normal";
      case "BROKEN": return "Damaged / Broken";
      case "LOST": return "Lost";
      case "NOT_RETURNED": return "Not Returned";
      default: return cond || "N/A";
    }
  };

  const formatStatusBox = (issued: boolean, cond: string) => {
    if (!issued) return "☐ Good   ☐ Not good";
    const isGood = cond === "NEW" || cond === "OLD";
    return isGood ? "☑ Good   ☐ Not good" : "☐ Good   ☑ Not good";
  };

  const formatWithdrawQty = (issued: boolean, cond: string) => {
    if (!issued) return "0";
    if (cond === "LOST" || cond === "NOT_RETURNED") return "0";
    return "1";
  };

  const formatGoodsStatusBox = (status?: string) => {
    if (status === "GOOD") return "☑ Good   ☐ Not good";
    if (status === "NOT_GOOD") return "☐ Good   ☑ Not good";
    return "☐ Good   ☐ Not good";
  };

  const goodsCtx: Record<string, string> = {};
  const goodsInput = Array.isArray(payload.goods_items) ? payload.goods_items : [];
  for (let i = 1; i <= 5; i++) {
    const row = goodsInput[i - 1];
    goodsCtx[`goods_${i}_issued_date`] = (row?.issued_date || "").trim();
    goodsCtx[`goods_${i}_withdraw_qty`] = (row?.withdraw_qty || "").trim();
    goodsCtx[`goods_${i}_status_box`] = formatGoodsStatusBox(row?.status);
  }

  const otherCtx: Record<string, string> = {};
  const otherInput = Array.isArray(payload.other_items) ? payload.other_items : [];
  for (let i = 1; i <= 3; i++) {
    const row = otherInput[i - 1];
    const hasContent = Boolean(
      (row?.name || "").trim() ||
        (row?.unit || "").trim() ||
        (row?.issued_date || "").trim() ||
        (row?.withdraw_qty || "").trim()
    );
    otherCtx[`other_${i}_no`] = hasContent ? String(i) : "";
    otherCtx[`other_${i}_name`] = (row?.name || "").trim();
    otherCtx[`other_${i}_unit`] = (row?.unit || "").trim();
    otherCtx[`other_${i}_issued_date`] = (row?.issued_date || "").trim();
    otherCtx[`other_${i}_withdraw_qty`] = (row?.withdraw_qty || "").trim();
    otherCtx[`other_${i}_status_box`] = formatGoodsStatusBox(row?.status);
  }

  const receivingPartySigName =
    (payload.staff_name || "").trim() || signerName;

  const ctx03 = {
    branch_upper: branchUpper,
    branch_name: branchProvinceEn,
    branch_short: branchShort,
    branch_address: branchAddress,
    branch_phone: branchPhone || "........................",
    doc_day: dateParts.day,
    doc_month: dateParts.month,
    doc_month_name: dateParts.monthName,
    doc_year: dateParts.year,
    staff_name: staffName,
    staff_position: staffPosition,
    staff_id_no: staffIdNo,
    staff_id_date: staffIdDate,
    receiving_party_sig_name: receivingPartySigName,
    agent_code: agentCode,
    agent_name: agentName,
    id_no: payload.id_no,
    id_date: payload.id_date,
    termination_date: payload.termination_date,
    handover_date: handoverDate,
    reg_address: regAddress,
    party_a_rep: partyARepOther,
    signer_name: signerName,
    signer_title: signerShortTitle,
    termination_reason: terminationReasonText,
    printer_issued_label: payload.printer_issued ? "Issued" : "Not Issued",
    printer_cond_label: payload.printer_issued ? formatToolCondition(payload.printer_condition) : "N/A",
    printer_ded_label: payload.printer_deduction.toFixed(2),
    printer_handover_qty: payload.printer_issued ? "1" : "0",
    printer_withdraw_qty: formatWithdrawQty(payload.printer_issued, payload.printer_condition),
    printer_status_box: formatStatusBox(payload.printer_issued, payload.printer_condition),
    scale_issued_label: payload.scale_issued ? "Issued" : "Not Issued",
    scale_cond_label: payload.scale_issued ? formatToolCondition(payload.scale_condition) : "N/A",
    scale_ded_label: payload.scale_deduction.toFixed(2),
    scale_handover_qty: payload.scale_issued ? "1" : "0",
    scale_withdraw_qty: formatWithdrawQty(payload.scale_issued, payload.scale_condition),
    scale_status_box: formatStatusBox(payload.scale_issued, payload.scale_condition),
    basket_issued_label: payload.basket_issued ? "Issued" : "Not Issued",
    basket_cond_label: payload.basket_issued ? formatToolCondition(payload.basket_condition) : "N/A",
    basket_ded_label: payload.basket_deduction.toFixed(2),
    basket_handover_qty: payload.basket_issued ? "1" : "0",
    basket_withdraw_qty: formatWithdrawQty(payload.basket_issued, payload.basket_condition),
    basket_status_box: formatStatusBox(payload.basket_issued, payload.basket_condition),
    ...goodsCtx,
    ...otherCtx,
    ded_tool: calc.ded_tool.toFixed(2),
  };

  // 6. Build Document 04 Context (Internal Assessment)
  const internalDeptTotal = Number(
    (calc.ded_ar + calc.ass_inventory + calc.ass_damaged + calc.ass_penalty).toFixed(2)
  );
  const internalDeptWords = money_words(internalDeptTotal);

  const ctx04 = {
    branch_upper: branchUpper,
    branch_short: branchShort,
    doc_day: dateParts.day,
    doc_month: dateParts.month,
    doc_month_name: dateParts.monthName,
    doc_year: dateParts.year,
    agent_code: agentCode,
    agent_name: agentName,
    branch_name: branchProvinceEn,
    reg_address: regAddress,
    termination_date: payload.termination_date,
    signer_name: signerName,
    signer_title: signerTitle,
    signer_title_upper: signerShortTitle.toUpperCase(),
    ded_tool: calc.ded_tool.toFixed(2),
    ass_tool: calc.ded_tool.toFixed(2),
    ass_ar: calc.ded_ar.toFixed(2),
    ass_inventory: calc.ass_inventory.toFixed(2),
    ass_damaged: calc.ass_damaged.toFixed(2),
    ass_penalty: calc.ass_penalty.toFixed(2),
    ass_total: internalDeptTotal.toFixed(2),
    ass_total_words: internalDeptWords,
  };

  // 7. Build Document 05 Context (Final Deposit Settlement)
  const ctx05 = {
    branch_upper: branchUpper,
    branch_name: branchProvinceEn,
    branch_short: branchShort,
    doc_day: dateParts.day,
    doc_month: dateParts.month,
    doc_month_name: dateParts.monthName,
    doc_year: dateParts.year,
    doc_date: payload.termination_date,
    party_a_rep: partyARepOther,
    agent_title: agentTitle,
    agent_code: agentCode,
    agent_name: agentName,
    id_no: payload.id_no,
    id_date: payload.id_date,
    phone: phone,
    home_address: homeAddress,
    reg_address: regAddress,
    contract_date: payload.contract_date,
    termination_date: payload.termination_date,
    signer_name: signerName,
    signer_title: signerTitle,
    initial_deposit: calc.initial_deposit.toFixed(2),
    ded_tool: calc.ded_tool.toFixed(2),
    ded_ar: calc.ded_ar.toFixed(2),
    ded_goods: calc.ded_goods.toFixed(2),
    ded_total: calc.ded_total.toFixed(2),
    net_refund: calc.net_refund.toFixed(2),
    net_words: calc.net_words,
    bank_name: payload.bank_name || "eMoney",
    account_name: payload.account_name || agentName,
    account_no: payload.account_no,
  };

  // 7.5 Build Document 06 Context (Statement)
  const ctx06 = {
    branch_upper: branchUpper,
    branch_name: branchProvinceEn,
    branch_short: branchShort,
    doc_day: dateParts.day,
    doc_month: dateParts.month,
    doc_month_name: dateParts.monthName,
    doc_year: dateParts.year,
    agent_code: agentCode,
    agent_name: agentName,
    agent_name_upper: (agentName || "").toUpperCase(),
    bank_name: payload.bank_name || "eMoney",
    account_name: payload.account_name || agentName,
    account_name_upper: (payload.account_name || agentName || "").toUpperCase(),
    account_no: payload.account_no || "",
    net_refund: calc.net_refund.toFixed(2),
    net_words: calc.net_words,
    termination_reason: terminationReasonText,
    statement_remark: (payload.statement_remark || "").trim(),
  };

  // 8. Render ONLY the ticked documents
  const cleanSlug = (agentName || "Agent").replace(/[^A-Za-z0-9]+/g, "_");
  const zip = new PizZip();

  let doc02Buffer: Buffer | undefined;
  let doc02Filename: string | undefined;
  if (selectedDocs.includes("doc02")) {
    doc02Buffer = renderSingleDocx("02_termination_agreement.docx", ctx02);
    doc02Filename = `02_termination_agreement_${agentCode}_${cleanSlug}.docx`;
    zip.file(doc02Filename, doc02Buffer);
  }

  let doc03Buffer: Buffer | undefined;
  let doc03Filename: string | undefined;
  if (selectedDocs.includes("doc03")) {
    doc03Buffer = renderSingleDocx("03_tool_withdraw.docx", ctx03);
    doc03Filename = `03_tool_withdraw_${agentCode}_${cleanSlug}.docx`;
    zip.file(doc03Filename, doc03Buffer);
  }

  let doc04Buffer: Buffer | undefined;
  let doc04Filename: string | undefined;
  if (selectedDocs.includes("doc04")) {
    doc04Buffer = renderSingleDocx("04_internal_assessment.docx", ctx04);
    doc04Filename = `04_internal_assessment_${agentCode}_${cleanSlug}.docx`;
    zip.file(doc04Filename, doc04Buffer);
  }

  let doc05Buffer: Buffer | undefined;
  let doc05Filename: string | undefined;
  if (selectedDocs.includes("doc05")) {
    doc05Buffer = renderSingleDocx("05_final_settlement.docx", ctx05);
    doc05Filename = `05_final_settlement_${agentCode}_${cleanSlug}.docx`;
    zip.file(doc05Filename, doc05Buffer);
  }

  let doc06Buffer: Buffer | undefined;
  let doc06Filename: string | undefined;
  if (selectedDocs.includes("doc06")) {
    doc06Buffer = renderSingleDocx("06_statement.docx", ctx06);
    doc06Filename = `06_statement_STA_VTC_${branchShort}_${agentCode}_${cleanSlug}.docx`;
    zip.file(doc06Filename, doc06Buffer);
  }

  // Generate STA Excel Report for legacy 4-doc Termination Contract flow
  let staReportBuffer: Buffer | undefined;
  let staReportFilename: string | undefined;
  if (!isSelectiveMode) {
    staReportBuffer = await generateStaReport(payload, calc, branch);
    staReportFilename = `STA_Termination_Summary_${agentCode}_${cleanSlug}.xlsx`;
    zip.file(staReportFilename, staReportBuffer);
  }

  // Generate ID Card PDF if photo(s) uploaded
  let idCardPdfBuffer: Buffer | undefined;
  let idCardPdfFilename: string | undefined;
  if (Array.isArray(payload.id_card_photos) && payload.id_card_photos.length > 0) {
    idCardPdfBuffer = generateIdCardPdf(payload.id_card_photos);
    idCardPdfFilename = `01_id_card_${agentCode}_${cleanSlug}.pdf`;
    zip.file(idCardPdfFilename, idCardPdfBuffer);
  }

  const zipBuffer = zip.generate({ type: "nodebuffer", compression: "DEFLATE" });
  const zipFilename = isSelectiveMode
    ? `Withdraw_Equipment_Docs_${branchShort}_${agentCode}_${cleanSlug}.zip`
    : `Termination_Docs_${agentCode}_${cleanSlug}.zip`;

  return {
    selectedDocs,
    calc,
    normalizedPayload: payload,
    doc02Buffer,
    doc02Filename,
    doc03Buffer,
    doc03Filename,
    doc04Buffer,
    doc04Filename,
    doc05Buffer,
    doc05Filename,
    doc06Buffer,
    doc06Filename,
    staReportBuffer,
    staReportFilename,
    idCardPdfBuffer,
    idCardPdfFilename,
    zipBuffer,
    zipFilename,
    contexts: {
      doc02: ctx02,
      doc03: ctx03,
      doc04: ctx04,
      doc05: ctx05,
      doc06: ctx06,
    },
  };
}
