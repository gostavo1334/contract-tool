/**
 * Metfone Express Agent Termination Contract Logic & Calculations
 * 
 * Implements the technical and business logic specification:
 * - 4 individual termination reports (02, 03, 04, 05)
 * - Signer hierarchy: Doc 02 is strictly Branch Director; Docs 03, 04, 05 follow case parameter.
 * - Financial calculation with 2-decimal precision.
 * - Spelled-out English currency words (money_words).
 * - Address & text normalization rules.
 */

export const TERMINATION_EQUIP_PRICES = {
  printer: 150.0,
  scale: 65.0,
  basket: 35.0,
} as const;

export const TERMINATION_REASONS = [
  "Insufficient capital or funds",
  "Agent voluntarily resigns",
  "Low sales performance",
  "Relocating or changing business",
  "Personal or family reasons",
  "Delayed or unpaid deposit",
  "Breach of contract terms",
  "Mutual agreement",
  "Other (specify)",
] as const;

export type TerminationSigner = "BRANCH_DIRECTOR" | "VGD";

export type ToolCondition = "NEW" | "OLD" | "BROKEN" | "LOST" | "NOT_RETURNED";

export interface TerminationToolItem {
  code: "printer" | "scale" | "basket";
  name: string;
  price: number;
  issued: boolean;
  condition: ToolCondition;
  deduction: number;
  returned: boolean;
}

export interface TerminationPhotoItem {
  dataUrl: string;
  width: number;
  height: number;
  name?: string;
}

export interface TerminationFormPayload {
  agent_id?: number | null;
  agent_code: string;
  branch_code: string;
  termination_date: string; // DD/MM/YYYY or YYYY-MM-DD
  contract_date: string; // DD/MM/YYYY or YYYY-MM-DD
  handover_date?: string; // DD/MM/YYYY for Doc 03 Tool Handover
  termination_reason?: string;
  id_card_photos?: TerminationPhotoItem[];
  signer: TerminationSigner;
  vgd_name?: string;
  vgd_title?: string;

  // Agent / Party B details
  agent_title?: string; // "Mr.", "Mrs.", "Ms.", "លោក", "លោកស្រី"
  agent_name: string;
  id_no: string;
  id_date: string;
  phone: string;
  reg_address: string;
  home_address: string;

  // Banking Disbursement
  bank_name: string;
  account_name: string;
  account_no: string;

  // Financial fields
  base_security_deposit: number; // default 250.00

  // Equipment Handover Status
  printer_issued: boolean;
  printer_condition: ToolCondition;
  printer_deduction: number;

  scale_issued: boolean;
  scale_condition: ToolCondition;
  scale_deduction: number;

  basket_issued: boolean;
  basket_condition: ToolCondition;
  basket_deduction: number;

  ded_tool?: number; // Optional direct override for total tool deduction

  // Operational Liabilities (Assessment)
  ass_ar: number; // Unpaid Accounts Receivable (COD / shipping fees)
  ass_inventory: number; // Value of missing parcels in transit
  ass_damaged: number; // Value of damaged shipments
  ass_penalty: number; // Operational breach penalties
}

export interface TerminationCalculationResult {
  // Deposit
  base_security_deposit: number;
  issued_equip_total: number;
  initial_deposit: number;

  // Deductions
  ded_tool: number;
  ded_ar: number;
  ass_inventory: number;
  ass_damaged: number;
  ass_penalty: number;
  ded_goods: number;
  ded_total: number;

  // Net Refund
  net_refund: number;
  net_words: string;

  // Internal Assessment
  ass_total: number;
  ass_total_words: string;
}

// ----------------------------------------------------------------
// 1. Text & Address Normalization (Section 5)
// ----------------------------------------------------------------

/**
 * Title casing Latin text, preserves non-Latin (Khmer).
 * e.g., "sok SEREI samoeun" -> "Sok Serei Samoeun"
 */
export function normalizeAgentName(name: string): string {
  if (!name) return "";
  const trimmed = name.trim();
  // If predominantly Latin, title-case words
  return trimmed
    .split(/\s+/)
    .map((word) => {
      // Check if word contains Latin letters
      if (/^[a-zA-Z\.\-]+$/.test(word)) {
        return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
      }
      return word;
    })
    .join(" ");
}

/**
 * Strips all spaces, converts to uppercase.
 * e.g., "pnp a 001" -> "PNPA001"
 */
export function normalizeAgentCode(code: string): string {
  if (!code) return "";
  return code.replace(/\s+/g, "").toUpperCase();
}

/**
 * Converts international Cambodia prefix +855 / 855 to local 0.
 * e.g., "+855 97 885 0091" -> "0978850091"
 */
export function normalizePhone(phone: string): string {
  if (!phone) return "";
  let digits = phone.replace(/[^0-9]/g, "");
  if (digits.startsWith("855")) {
    digits = "0" + digits.slice(3);
  }
  if (!digits.startsWith("0") && digits.length >= 8) {
    digits = "0" + digits;
  }
  return digits;
}

/**
 * Phnom Penh Address: Adds Phum, Sangkat, Khan prefix for capital if missing.
 * e.g., "Dangkao, Prey Sa, Mphey Buon" -> "Phum Mphey Buon, Sangkat Prey Sa, Khan Dangkao, Phnom Penh"
 */
export function normalizePhnomPenhAddress(addr: string): string {
  if (!addr) return "";
  const trimmed = addr.trim();
  if (trimmed.includes("Phum") || trimmed.includes("Sangkat") || trimmed.includes("Khan")) {
    return trimmed;
  }
  const parts = trimmed.split(/,\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    // Expected order in shorthand: Khan, Sangkat, Phum OR Phum, Sangkat, Khan
    // If last part is known Khan, format accordingly
    const p1 = parts[0];
    const p2 = parts[1];
    const p3 = parts[2];
    return `Phum ${p3}, Sangkat ${p2}, Khan ${p1}, Phnom Penh`;
  }
  return trimmed;
}

/**
 * Provincial Address: Adds Phum, Commune, District, Province prefix if missing.
 * e.g., "Bavel, Bavel, Bavel (Battambang)" -> "Phum Bavel, Commune Bavel, District Bavel, Battambang Province"
 */
export function normalizeProvincialAddress(addr: string, provinceName = ""): string {
  if (!addr) return "";
  const trimmed = addr.trim();
  if (trimmed.includes("Commune") || trimmed.includes("District")) {
    return trimmed;
  }

  let prov = provinceName;
  let cleanAddr = trimmed;
  const match = trimmed.match(/\((.*?)\)/);
  if (match) {
    prov = match[1].replace(/Province/i, "").trim();
    cleanAddr = trimmed.replace(/\(.*?\)/, "").trim();
  }

  const parts = cleanAddr.split(/,\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const p1 = parts[0];
    const p2 = parts[1];
    const p3 = parts[2];
    const provSuffix = prov ? `, ${prov} Province` : "";
    return `Phum ${p1}, Commune ${p2}, District ${p3}${provSuffix}`;
  }
  return trimmed;
}

/**
 * General Address Normalizer
 */
export function normalizeAddress(addr: string, branchCode = "", province = ""): string {
  if (!addr) return "";
  const trimmed = addr.trim();

  // If already formatted with prefixes, return
  if (
    (trimmed.includes("Phum") && trimmed.includes("Sangkat") && trimmed.includes("Khan")) ||
    (trimmed.includes("Phum") && trimmed.includes("Commune") && trimmed.includes("District"))
  ) {
    return trimmed;
  }

  // If contains parenthesized province or known province indicator outside PP
  const hasParenthesisProvince = /\(.*?\)/.test(trimmed);
  const isExplicitPP =
    trimmed.toLowerCase().includes("phnom penh") ||
    trimmed.toLowerCase().includes("khan") ||
    trimmed.toLowerCase().includes("sangkat");

  if (!isExplicitPP && (hasParenthesisProvince || (province && !province.toLowerCase().includes("phnom penh")))) {
    return normalizeProvincialAddress(trimmed, province);
  }

  const isPP =
    isExplicitPP ||
    branchCode.toUpperCase().startsWith("PNP") ||
    province.toLowerCase().includes("phnom penh");

  if (isPP) {
    return normalizePhnomPenhAddress(trimmed);
  }
  return normalizeProvincialAddress(trimmed, province);
}

// ----------------------------------------------------------------
// 2. Number to Spelled-Out English Words (money_words)
// ----------------------------------------------------------------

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

function convertBelowThousand(n: number): string {
  if (n === 0) return "";
  if (n < 20) return ONES[n];
  if (n < 100) {
    const ten = TENS[Math.floor(n / 10)];
    const one = ONES[n % 10];
    return one ? `${ten}-${one}` : ten;
  }
  const hundred = ONES[Math.floor(n / 100)] + " Hundred";
  const rest = n % 100;
  if (rest > 0) {
    return `${hundred} ${convertBelowThousand(rest)}`;
  }
  return hundred;
}

function numberToWords(num: number): string {
  if (num === 0) return "Zero";
  let n = Math.floor(Math.abs(num));
  let result = "";

  const millions = Math.floor(n / 1000000);
  n %= 1000000;
  const thousands = Math.floor(n / 1000);
  const remaining = n % 1000;

  if (millions > 0) {
    result += `${convertBelowThousand(millions)} Million `;
  }
  if (thousands > 0) {
    result += `${convertBelowThousand(thousands)} Thousand `;
  }
  if (remaining > 0) {
    result += `${convertBelowThousand(remaining)} `;
  }

  return result.trim();
}

/**
 * Converts a numeric dollar and cent amount into capitalized English words.
 * Specification:
 * - Number: $439.50
 * - Output: "Four Hundred Thirty-Nine U.S. Dollars and Fifty Cents only"
 * - If 0 cents: "Five Hundred U.S. Dollars only"
 */
export function money_words(amount: number): string {
  const rounded = Math.round(amount * 100) / 100;
  const dollars = Math.floor(rounded);
  const cents = Math.round((rounded - dollars) * 100);

  const dollarWord = dollars === 1 ? "U.S. Dollar" : "U.S. Dollars";
  const dollarsInWords = numberToWords(dollars);

  if (cents > 0) {
    const centsInWords = numberToWords(cents);
    const centWord = cents === 1 ? "Cent" : "Cents";
    return `${dollarsInWords} ${dollarWord} and ${centsInWords} ${centWord} only`;
  }

  return `${dollarsInWords} ${dollarWord} only`;
}

// ----------------------------------------------------------------
// 3. Financial Calculation Engine (Section 3)
// ----------------------------------------------------------------

export function calculateTerminationFinancials(
  payload: TerminationFormPayload
): TerminationCalculationResult {
  const baseDeposit = Number(payload.base_security_deposit) || 0;

  // Standard issued prices
  const printerPrice = payload.printer_issued ? TERMINATION_EQUIP_PRICES.printer : 0;
  const scalePrice = payload.scale_issued ? TERMINATION_EQUIP_PRICES.scale : 0;
  const basketPrice = payload.basket_issued ? TERMINATION_EQUIP_PRICES.basket : 0;
  const issuedEquipTotal = printerPrice + scalePrice + basketPrice;

  // Total Initial Deposit = Base Security Deposit + sum(Issued Equipment Prices)
  const initialDeposit = Number((baseDeposit + issuedEquipTotal).toFixed(2));

  // Tool / Equipment Depreciation & Loss (Ded_tool)
  const calculatedToolDeduction = (
    (Number(payload.printer_deduction) || 0) +
    (Number(payload.scale_deduction) || 0) +
    (Number(payload.basket_deduction) || 0)
  );
  const dedTool = Number(
    (
      payload.ded_tool !== undefined && payload.ded_tool !== null && !isNaN(Number(payload.ded_tool))
        ? Number(payload.ded_tool)
        : calculatedToolDeduction
    ).toFixed(2)
  );

  // Outstanding AR (Ded_ar)
  const dedAr = Number((Number(payload.ass_ar) || 0).toFixed(2));

  // Goods Shortage, Damage & Penalty (Ded_goods = inventory + damaged + penalty)
  const assInventory = Number((Number(payload.ass_inventory) || 0).toFixed(2));
  const assDamaged = Number((Number(payload.ass_damaged) || 0).toFixed(2));
  const assPenalty = Number((Number(payload.ass_penalty) || 0).toFixed(2));
  const dedGoods = Number((assInventory + assDamaged + assPenalty).toFixed(2));

  // Total Deductions = Ded_tool + Ded_ar + Ded_goods
  const dedTotal = Number((dedTool + dedAr + dedGoods).toFixed(2));

  // Net Refund = Total Initial Deposit - Total Deductions
  const netRefund = Number((initialDeposit - dedTotal).toFixed(2));

  // Internal Assessment Total (including Tool / Equipment Deduction)
  const assTotal = Number((dedTool + dedAr + assInventory + assDamaged + assPenalty).toFixed(2));

  return {
    base_security_deposit: baseDeposit,
    issued_equip_total: issuedEquipTotal,
    initial_deposit: initialDeposit,
    ded_tool: dedTool,
    ded_ar: dedAr,
    ass_inventory: assInventory,
    ass_damaged: assDamaged,
    ass_penalty: assPenalty,
    ded_goods: dedGoods,
    ded_total: dedTotal,
    net_refund: netRefund,
    net_words: money_words(netRefund),
    ass_total: assTotal,
    ass_total_words: money_words(assTotal),
  };
}
