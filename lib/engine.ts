import fs from "fs";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import {
  formatContractDate,
  parseDateParts,
  composeKhmerAddress,
  toLatinDigits,
  formatDigitsByStyle,
  transliterateKhmerToLatin,
  stripTitle,
  type DigitStyle,
} from "./khmer";
import { composeEnglishAddress } from "./gazetteer";
import {
  type Branch,
  type ContractFormPayload,
  directorBodyName,
  detectBranchFromCode,
  KHMER_TO_ENGLISH_PROVINCE,
} from "./shared";

const TEMPLATES_DIR = path.join(process.cwd(), "templates");

// Dotted lines matching original docx for company fields in old template
const OLD_COMPANY_DOTS: Record<string, string> = {
  company_name: ".".repeat(74),
  company_law: ".".repeat(108),
  company_reg_no: ".".repeat(106),
  company_reg_date: ".".repeat(83),
  company_tax_no: ".".repeat(58),
  company_address: ".".repeat(106),
};

export interface PreparedContext {
  template_type: "NEW" | "OLD";
  lang: "kh" | "en";
  signer_type: "BRANCH_DIRECTOR" | "VICE_DIRECTOR";
  digit_style: DigitStyle;
  date_info: ReturnType<typeof formatContractDate>;
  eq_printer_bool: boolean;
  eq_scale_bool: boolean;
  eq_basket_bool: boolean;
  eq_deposit_total: number;
  fixed_deposit: number;
  address_full: string;
  context: Record<string, any>;
}

export function buildTemplateContext(
  payload: ContractFormPayload,
  branch: Branch,
  settings?: { new_digit_style?: DigitStyle; old_digit_style?: DigitStyle }
): PreparedContext {
  const templateType: "NEW" | "OLD" = payload.template_type === "OLD" ? "OLD" : "NEW";
  const lang: "kh" | "en" = payload.lang === "en" ? "en" : "kh";
  const isEn = lang === "en";

  const defaultDigitStyle: DigitStyle = templateType === "NEW" ? "khmer" : "latin";
  const settingKey = templateType === "NEW" ? "new_digit_style" : "old_digit_style";
  const digitStyle: DigitStyle = isEn
    ? "latin"
    : (payload.digit_style || settings?.[settingKey] || defaultDigitStyle);

  const dateInfo = formatContractDate(payload.contract_date, templateType);
  const parsedDate = parseDateParts(payload.contract_date);
  const pad = (n: number, len = 2) => String(n).padStart(len, "0");

  const signerType: "BRANCH_DIRECTOR" | "VICE_DIRECTOR" =
    payload.signer_type === "VICE_DIRECTOR" ? "VICE_DIRECTOR" : "BRANCH_DIRECTOR";
  const isViceDirector = signerType === "VICE_DIRECTOR";
  const viceName = (payload.vice_director_name || "Nguyen Hoang Trung").trim();
  const directorBody = isViceDirector ? viceName : directorBodyName(branch);
  const directorLatin = isViceDirector ? viceName : branch.director_latin.trim();
  const branchProvinceKh = branch.province_kh.trim();
  const branchProvinceEn = KHMER_TO_ENGLISH_PROVINCE[branchProvinceKh] || branchProvinceKh;

  const rawTitle = (payload.agent_title || "").trim();
  const agentTitleKh = rawTitle || "លោក";
  const AGENT_TITLE_EN_MAP: Record<string, string> = {
    "លោក": "Mr.",
    "លោកស្រី": "Mrs.",
    "អ្នកនាង": "Ms.",
    "អ្នកស្រី": "Mrs.",
    "កញ្ញា": "Ms.",
  };
  const agentTitleEn = AGENT_TITLE_EN_MAP[agentTitleKh] || "Mr.";

  let agentNameKh = stripTitle(payload.name_kh || "");
  let agentNameLatin = (payload.name_latin || "").trim();
  if (!agentNameLatin && agentNameKh) {
    agentNameLatin = transliterateKhmerToLatin(agentNameKh);
  }

  const rawId = (payload.id_number || "").trim();
  const rawPhone = (payload.phone || "").trim();
  const rawBankNo = (payload.bank_account_no || "").trim();

  const idNumberFmt = formatDigitsByStyle(rawId, digitStyle);
  const phoneFmt = formatDigitsByStyle(rawPhone, digitStyle);
  const bankNoFmt = formatDigitsByStyle(rawBankNo, digitStyle);

  let addressKhmer = (payload.address_full || "").trim();
  if (!addressKhmer) {
    addressKhmer = composeKhmerAddress({
      house_no: payload.house_no,
      street: payload.street,
      village: payload.village,
      commune: payload.commune,
      district: payload.district,
      province: payload.province,
    });
  }

  const addressEnglish = composeEnglishAddress({
    house_no: payload.house_no,
    street: payload.street,
    village: payload.village,
    commune: payload.commune,
    district: payload.district,
    province: payload.province,
    address_full: payload.address_full,
  });

  const effectiveAddress = isEn ? addressEnglish : addressKhmer;

  const bankName = (payload.bank_name || "eMoney").trim();
  const bankAccountName = (payload.bank_account_name || agentNameLatin).trim();
  const email = (payload.email || "").trim();

  const eqPrinterBool = templateType === "OLD" ? true : Boolean(payload.eq_printer);
  const eqScaleBool = Boolean(payload.eq_scale);
  const eqBasketBool = Boolean(payload.eq_basket);

  const fixedDeposit =
    typeof payload.fixed_deposit === "number" && !Number.isNaN(payload.fixed_deposit)
      ? Math.max(0, payload.fixed_deposit)
      : 50;
  const eqEquipmentTotal =
    (eqPrinterBool ? 150 : 0) + (eqScaleBool ? 65 : 0) + (eqBasketBool ? 35 : 0);
  const eqDepositTotal = fixedDeposit + eqEquipmentTotal;

  const companyAddressEn = payload.company_address
    ? composeEnglishAddress({ address_full: payload.company_address })
    : "";

  const companyCtx: Record<string, string> = {};
  for (const [key, defaultDots] of Object.entries(OLD_COMPANY_DOTS)) {
    const val = ((payload as any)[key] || "").trim();
    if (key === "company_address" && isEn && val) {
      companyCtx[key] = companyAddressEn || val;
    } else {
      companyCtx[key] = val || defaultDots;
    }
  }

  const contractNo = (payload.agent_code || payload.contract_no || "").trim().toUpperCase();

  const context: Record<string, any> = {
    contract_no: contractNo,
    agent_code: contractNo,
    day: isEn ? pad(parsedDate.d) : dateInfo.day,
    month: isEn ? pad(parsedDate.m) : dateInfo.month,
    year: isEn ? pad(parsedDate.y, 4) : dateInfo.year,
    director_body_name: directorBody,
    director_title_kh: isViceDirector ? "អគ្គនាយករង" : "នាយកសាខា",
    director_title_en: isViceDirector ? "Vice General Director" : "Branch Director",
    branch_province_kh: isViceDirector ? "" : branchProvinceKh,
    branch_province_en: isViceDirector ? "" : branchProvinceEn,
    director_latin: directorLatin,
    agent_title_kh: agentTitleKh,
    agent_title_en: agentTitleEn,
    agent_name_kh: agentNameKh,
    agent_name_latin: agentNameLatin,
    id_number: idNumberFmt,
    phone: phoneFmt,
    email: email,
    address: effectiveAddress,
    registration_address: effectiveAddress,
    bank_name: bankName,
    bank_account_name: bankAccountName,
    bank_account_no: bankNoFmt,
    eq_printer: eqPrinterBool
      ? isEn && templateType === "OLD"
        ? "Compulsory"
        : "☑"
      : "☐",
    eq_scale: eqScaleBool ? "☑" : "☐",
    eq_basket: eqBasketBool ? "☑" : "☐",
    eq_deposit_sum: `$${eqEquipmentTotal}`,
    ...companyCtx,
  };

  return {
    template_type: templateType,
    lang,
    signer_type: signerType,
    digit_style: digitStyle,
    date_info: dateInfo,
    eq_printer_bool: eqPrinterBool,
    eq_scale_bool: eqScaleBool,
    eq_basket_bool: eqBasketBool,
    eq_deposit_total: eqDepositTotal,
    fixed_deposit: fixedDeposit,
    address_full: effectiveAddress,
    context,
  };
}

export function renderDocxBuffer(prepared: PreparedContext): Buffer {
  let tplName: string;
  if (prepared.lang === "en") {
    tplName =
      prepared.template_type === "NEW"
        ? "new_agreement_en_template.docx"
        : "old_agreement_en_template.docx";
  } else {
    tplName =
      prepared.template_type === "NEW"
        ? "new_agreement_template.docx"
        : "old_agreement_template.docx";
  }

  const primaryPath = path.join(process.cwd(), "templates", tplName);
  const fallbackPath = path.join(process.cwd(), "web", "templates", tplName);
  const tplPath = fs.existsSync(primaryPath) ? primaryPath : fallbackPath;
  const content = fs.readFileSync(tplPath);
  const zip = new PizZip(content);

  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: "{{", end: "}}" },
  });

  doc.render(prepared.context);
  const outZip = doc.getZip();
  if (prepared.signer_type === "VICE_DIRECTOR") {
    const docXmlFile = outZip.file("word/document.xml");
    if (docXmlFile) {
      let xml = docXmlFile.asText();
      if (prepared.lang === "en") {
        xml = xml
          .replace(/Branch Director of\s+/g, "Vice General Director")
          .replace(/Branch Director of/g, "Vice General Director")
          .replace(/Branch Director/g, "Vice General Director");
      } else {
        xml = xml
          .replace(/នាយកសាខា\s+/g, "អគ្គនាយករង")
          .replace(/នាយកសាខា/g, "អគ្គនាយករង");
      }
      outZip.file("word/document.xml", xml);
    }
  }
  return outZip.generate({ type: "nodebuffer", compression: "DEFLATE" });
}

const execFileAsync = promisify(execFile);

function findSofficeBinary(): string | null {
  const candidates = [
    "/opt/homebrew/bin/soffice",
    "/usr/local/bin/soffice",
    "/Applications/LibreOffice.app/Contents/MacOS/soffice",
    "/usr/bin/soffice",
    "/usr/bin/libreoffice",
  ];
  for (const c of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ c)) {
      try {
        fs.accessSync(c, fs.constants.X_OK);
        return c;
      } catch {
        // continue
      }
    }
  }
  return null;
}

export async function convertDocxToPdf(docxBuffer: Buffer): Promise<Buffer | null> {
  // 1. Try local LibreOffice (soffice)
  const soffice = findSofficeBinary();
  if (soffice) {
    let tmpDir = "";
    try {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "soffice_pdf_"));
      const docxPath = path.join(tmpDir, "contract.docx");
      const profileDir = path.join(tmpDir, "profile");
      fs.mkdirSync(profileDir, { recursive: true });
      fs.writeFileSync(docxPath, docxBuffer);

      await execFileAsync(
        soffice,
        [
          `-env:UserInstallation=file://${profileDir}`,
          "--headless",
          "--convert-to",
          "pdf",
          "--outdir",
          tmpDir,
          docxPath,
        ],
        { timeout: 45000 }
      );

      const pdfPath = path.join(tmpDir, "contract.pdf");
      if (fs.existsSync(/*turbopackIgnore: true*/ pdfPath)) {
        const pdfBuf = fs.readFileSync(pdfPath);
        return pdfBuf;
      }
    } catch (err) {
      console.warn("Local LibreOffice conversion error:", err);
    } finally {
      if (tmpDir && fs.existsSync(/*turbopackIgnore: true*/ tmpDir)) {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        } catch {}
      }
    }
  }

  // 2. Try external converter microservice (e.g. Gotenberg)
  const converterUrl = process.env.PDF_CONVERTER_URL;
  if (converterUrl) {
    try {
      const formData = new FormData();
      const blob = new Blob([new Uint8Array(docxBuffer)], {
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      formData.append("files", blob, "contract.docx");

      const res = await fetch(converterUrl, {
        method: "POST",
        body: formData,
      });
      if (res.ok) {
        const arrayBuf = await res.arrayBuffer();
        return Buffer.from(arrayBuf);
      }
      console.warn("External PDF converter failed with status:", res.status);
    } catch (err) {
      console.warn("PDF conversion error:", err);
    }
  }

  return null;
}
