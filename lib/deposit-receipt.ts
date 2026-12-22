import fs from "fs";
import path from "path";
import { jsPDF } from "jspdf";
import { parseTerminationDateParts } from "./termination";

export interface UploadedPhotoPayload {
  dataUrl: string;
  width: number;
  height: number;
  name?: string;
}

export interface DepositReceiptInput {
  contractNo: string;
  contractDate: string;
  agentName: string;
  idNumber: string;
  account: string;
  address: string;
  fixedDeposit: number;
  equipmentDeposit: number;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function belowThousand(n: number): string {
  if (n === 0) return "";
  if (n < 20) return ONES[n];
  if (n < 100) {
    const t = TENS[Math.floor(n / 10)];
    const o = ONES[n % 10];
    return o ? `${t}-${o}` : t;
  }
  const h = `${ONES[Math.floor(n / 100)]} Hundred`;
  const r = n % 100;
  return r > 0 ? `${h} ${belowThousand(r)}` : h;
}

function amountToWordsOnly(amount: number): string {
  const rounded = Math.round(Math.max(0, amount) * 100) / 100;
  const whole = Math.floor(rounded);
  const cents = Math.round((rounded - whole) * 100);

  let words = "";
  if (whole === 0) {
    words = "Zero";
  } else {
    let n = whole;
    const millions = Math.floor(n / 1_000_000);
    n %= 1_000_000;
    const thousands = Math.floor(n / 1_000);
    const rem = n % 1_000;
    if (millions > 0) words += `${belowThousand(millions)} Million `;
    if (thousands > 0) words += `${belowThousand(thousands)} Thousand `;
    if (rem > 0) words += `${belowThousand(rem)} `;
    words = words.trim();
  }

  if (cents > 0) {
    return `${words} and ${belowThousand(cents)} Cents`;
  }
  return words;
}

function loadMetfoneBannerBase64(): string | null {
  const candidates = [
    path.join(process.cwd(), "public", "metfone-banner.png"),
    path.join(process.cwd(), "web", "public", "metfone-banner.png"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return `data:image/png;base64,${fs.readFileSync(p).toString("base64")}`;
    }
  }
  return null;
}

function drawReceiptHalf(
  doc: jsPDF,
  startY: number,
  copyLabel: string,
  input: DepositReceiptInput,
  logoDataUrl: string | null
) {
  const pageW = 210;
  const leftX = 22;
  const rightCenterX = 158;
  const dateParts = parseTerminationDateParts(input.contractDate);

  // Left header: Metfone banner logo + company name
  if (logoDataUrl) {
    // 330 x 92 aspect ratio -> 48mm x 13.38mm
    doc.addImage(logoDataUrl, "PNG", leftX + 6, startY, 48, 13.4);
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("VIETTEL CAMBODIA PTE LTD", leftX + 30, startY + 18.5, { align: "center" });

  // Right header: Kingdom of Cambodia + Date
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("KINGDOM OF CAMBODIA", rightCenterX, startY + 9, { align: "center" });
  doc.text("Nation - Religion - King", rightCenterX, startY + 14, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `${dateParts.day} month ${dateParts.month} year ${dateParts.year}`,
    rightCenterX,
    startY + 21,
    { align: "center" }
  );

  // Centered Title
  let y = startY + 28;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("DEPOSIT RECEIPT", pageW / 2, y, { align: "center" });
  y += 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(copyLabel, pageW / 2, y, { align: "center" });
  y += 5;
  doc.text(`Number: ${input.contractNo || "..................."}`, pageW / 2, y, {
    align: "center",
  });

  // Body details
  y += 8;
  const maxTextW = 166;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);

  const lines: string[] = [
    `Name: ${input.agentName || "..........................."}`,
    `Contract number: ${input.contractNo || "..................."}`,
    `ID / Patent Number : ${input.idNumber || "..................."}`,
    `Account: ${input.account || "..........................."}`,
  ];

  for (const line of lines) {
    doc.text(line, leftX, y);
    y += 5.2;
  }

  // Address (can wrap to 2 lines cleanly)
  const addrLines = doc.splitTextToSize(
    `Address: ${input.address || "..........................."}`,
    maxTextW
  );
  doc.text(addrLines, leftX, y);
  y += addrLines.length * 4.8 + 0.6;

  doc.text("Pay for: Deposit for service usage limit", leftX, y);
  y += 5.5;

  // Amount (USD)
  const fixedAmt = Number(input.fixedDeposit) || 0;
  const equipAmt = Number(input.equipmentDeposit) || 0;
  const totalAmt = Number((fixedAmt + equipAmt).toFixed(2));

  doc.setFont("helvetica", "bold");
  doc.text("Amount (USD):", leftX, y);
  y += 5.2;

  doc.setFont("helvetica", "normal");
  const fixedLine = `- Fixed Deposit: USD ${fixedAmt.toFixed(2)} (${amountToWordsOnly(
    fixedAmt
  )} United States Dollars)`;
  const fixedWrapped = doc.splitTextToSize(fixedLine, maxTextW);
  doc.text(fixedWrapped, leftX, y);
  y += fixedWrapped.length * 4.8;

  const equipLine = `- Equipment Deposit: USD ${equipAmt.toFixed(2)} (${amountToWordsOnly(
    equipAmt
  )} United States Dollars)`;
  const equipWrapped = doc.splitTextToSize(equipLine, maxTextW);
  doc.text(equipWrapped, leftX, y);
  y += equipWrapped.length * 4.8 + 0.4;

  doc.setFont("helvetica", "bold");
  const totalLine = `Total amount in words: USD ${totalAmt.toFixed(2)} (${amountToWordsOnly(
    totalAmt
  )} United States Dollars)`;
  const totalWrapped = doc.splitTextToSize(totalLine, maxTextW);
  doc.text(totalWrapped, leftX, y);
  y += totalWrapped.length * 4.8 + 1.2;

  const noteWrapped = doc.splitTextToSize(
    "Note: Keep this income voucher to be the evidence when need to withdraw the deposit amount.",
    maxTextW
  );
  doc.text(noteWrapped, leftX, y);
  y += noteWrapped.length * 4.8 + 7;

  // Signature Row
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.text("PAYER", 44, y, { align: "center" });
  doc.text("SHOP STAFF", 102, y, { align: "center" });
  doc.text("CHIEF BUSINESS CENTER", 160, y, { align: "center" });
}

/**
 * Generates an A4 Deposit Receipt PDF with two copies on one page:
 * top half "(For Agent)" and bottom half "(For Book keeping)".
 */
export function generateDepositReceiptPdf(input: DepositReceiptInput): Buffer {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const logoDataUrl = loadMetfoneBannerBase64();

  // Top half: For Agent
  drawReceiptHalf(doc, 14, "(For Agent)", input, logoDataUrl);

  // Dotted cut line in the middle of A4 (y = 148.5mm)
  doc.setDrawColor(120, 120, 120);
  doc.setLineWidth(0.3);
  (doc as any).setLineDashPattern?.([1.2, 1.5], 0);
  doc.line(22, 148.5, 188, 148.5);
  (doc as any).setLineDashPattern?.([], 0);

  // Bottom half: For Book keeping
  drawReceiptHalf(doc, 158, "(For Book keeping)", input, logoDataUrl);

  return Buffer.from(doc.output("arraybuffer"));
}

/**
 * Converts one or more uploaded photos (e.g. ID Card Front & Back, or Transaction Emoney)
 * into a centered A4 PDF (one photo per page).
 */
export function generatePhotosPdf(photos: UploadedPhotoPayload[]): Buffer {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = 210;
  const pageH = 297;
  const margin = 12;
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

/**
 * Converts a single uploaded photo into a centered A4 PDF.
 */
export function generateSinglePhotoPdf(photo: UploadedPhotoPayload): Buffer {
  return generatePhotosPdf([photo]);
}
