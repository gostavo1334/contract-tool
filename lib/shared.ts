/** Shared types and pure helpers (safe for both server and client components). */

export type BodyNameFormat = "khmer" | "latin";

export interface Branch {
  code: string;
  province_kh: string;
  director_kh: string;
  director_latin: string;
  body_name_format: BodyNameFormat;
  next_seq: number;
  address_kh?: string;
  address_en?: string;
  phone?: string;
  updated_at?: string;
  /** Computed: branch code + 3-digit running number (from next_seq and contracts history). */
  next_contract_no: string;
}

export interface Agent {
  id: number;
  agent_code: string;
  branch_code: string;
  name_kh: string;
  name_latin: string;
  id_number: string;
  id_number_norm?: string;
  phone: string;
  phone_norm?: string;
  email: string;
  house_no: string;
  street: string;
  village: string;
  commune: string;
  district: string;
  province: string;
  address_full: string;
  bank_name: string;
  bank_account_name: string;
  bank_account_no: string;
  company_name: string;
  company_law: string;
  company_reg_no: string;
  company_reg_date: string;
  company_tax_no: string;
  company_address: string;
  sign_date?: string;
  created_at?: string;
  updated_at?: string;
}

export interface ContractRecord {
  id: number;
  contract_no: string;
  contract_date: string;
  branch_code: string;
  agent_id: number | null;
  agent_name_kh: string;
  agent_name_latin: string;
  agent_phone: string;
  agent_id_number: string;
  template_type: "NEW" | "OLD";
  eq_printer: boolean;
  eq_scale: boolean;
  eq_basket: boolean;
  eq_deposit_total: number;
  fixed_deposit: number;
  docx_path: string;
  pdf_path: string;
  payload?: Record<string, any> | null;
  created_at: string;
}

export type ContractTypeFilter =
  | "all"
  | "agent_contract"
  | "doc02"
  | "doc03"
  | "doc04"
  | "doc05"
  | "doc06"
  | "termination";

export interface ContractTypeMeta {
  key: ContractTypeFilter;
  labelEn: string;
  labelKh: string;
  group?: "all" | "agent" | "withdraw";
  badgeColor: string;
  badgeBg: string;
}

export const CONTRACT_TYPE_OPTIONS: ContractTypeMeta[] = [
  {
    key: "all",
    labelEn: "All Contracts",
    labelKh: "កិច្ចសន្យាទាំងអស់",
    group: "all",
    badgeColor: "#334155",
    badgeBg: "#f1f5f9",
  },
  {
    key: "agent_contract",
    labelEn: "New Agent Contract",
    labelKh: "កិច្ចសន្យាភ្នាក់ងារថ្មី",
    group: "agent",
    badgeColor: "#166534",
    badgeBg: "#dcfce7",
  },
  {
    key: "doc02",
    labelEn: "Agent Termination Agreement",
    labelKh: "កិច្ចព្រមព្រៀងបញ្ចប់ភ្នាក់ងារ",
    group: "withdraw",
    badgeColor: "#991b1b",
    badgeBg: "#fee2e2",
  },
  {
    key: "doc03",
    labelEn: "Record of Tool and Equipment Withdraw + Final Deposit Settlement Agreement",
    labelKh: "កំណត់ហេតុដកហូតសម្ភារៈ + កិច្ចព្រមព្រៀងស្តីអំពីចំនួនប្រាក់កក់ត្រូវសងភ្នាក់ងារវិញ",
    group: "withdraw",
    badgeColor: "#0f766e",
    badgeBg: "#ccfbf1",
  },
  {
    key: "doc04",
    labelEn: "Internal Assessment of Outstanding Liabilities & Damage",
    labelKh: "កំណត់ហេតុស្តីពីប្រាក់បំណុល និងការពិន័យលើភ្នាក់ងារ",
    group: "withdraw",
    badgeColor: "#92400e",
    badgeBg: "#fef3c7",
  },
  {
    key: "doc06",
    labelEn: "Statement",
    labelKh: "សំណើស្នើសុំគោលការណ៍បិទភ្នាក់ងារ",
    group: "withdraw",
    badgeColor: "#1d4ed8",
    badgeBg: "#dbeafe",
  },
  {
    key: "termination",
    labelEn: "Full Termination Package",
    labelKh: "កញ្ចប់បញ្ចប់កិច្ចសន្យាពេញលេញ",
    group: "withdraw",
    badgeColor: "#6b21a8",
    badgeBg: "#f3e8ff",
  },
];

export function classifyContractRecord(c: ContractRecord): ContractTypeMeta {
  const p = c.payload || {};
  if (p.is_termination || p.contract_type === "withdraw_equipment" || p.contract_type === "termination") {
    const docs: string[] = Array.isArray(p.selected_docs) ? p.selected_docs : [];
    if (docs.length > 0) {
      if (docs.includes("doc03")) {
        return CONTRACT_TYPE_OPTIONS.find((o) => o.key === "doc03")!;
      }
      if (docs.includes("doc02")) {
        return CONTRACT_TYPE_OPTIONS.find((o) => o.key === "doc02")!;
      }
      if (docs.includes("doc04")) {
        return CONTRACT_TYPE_OPTIONS.find((o) => o.key === "doc04")!;
      }
      if (docs.includes("doc06")) {
        return CONTRACT_TYPE_OPTIONS.find((o) => o.key === "doc06")!;
      }
      if (docs.includes("doc05")) {
        return {
          key: "doc05",
          labelEn: "Final Deposit Settlement",
          labelKh: "កិច្ចព្រមព្រៀងទូទាត់ប្រាក់កក់",
          badgeColor: "#0f766e",
          badgeBg: "#ccfbf1",
        };
      }
    }
    return CONTRACT_TYPE_OPTIONS.find((o) => o.key === "termination")!;
  }
  return CONTRACT_TYPE_OPTIONS.find((o) => o.key === "agent_contract")!;
}

export interface Settings {
  new_digit_style: "khmer" | "latin";
  old_digit_style: "khmer" | "latin";
}

export interface TagRef {
  location: string;
  tag: string;
  original_text: string;
  description: string;
}

export interface ContractFormPayload {
  template_type: "NEW" | "OLD";
  lang?: "kh" | "en";
  branch_code: string;
  contract_no: string;
  agent_code?: string;
  contract_date: string;
  signer_type?: "BRANCH_DIRECTOR" | "VICE_DIRECTOR";
  vice_director_name?: string;
  digit_style?: "khmer" | "latin" | null;
  agent_id?: number | null;
  agent_title?: string;
  name_kh: string;
  name_latin: string;
  id_number: string;
  phone: string;
  email: string;
  house_no: string;
  street: string;
  village: string;
  commune: string;
  district: string;
  province: string;
  address_full: string;
  bank_name: string;
  bank_account_name: string;
  bank_account_no: string;
  eq_printer: boolean;
  eq_scale: boolean;
  eq_basket: boolean;
  fixed_deposit?: number;
  company_name: string;
  company_law: string;
  company_reg_no: string;
  company_reg_date: string;
  company_tax_no: string;
  company_address: string;
}

export const EQUIPMENT_PRICES = { printer: 150, scale: 65, basket: 35 } as const;

/** Detect the branch prefix of an agent code (e.g. MONA011 -> MONA), longest known code first. */
export function detectBranchFromCode(code: string, branches: Pick<Branch, "code">[]): string {
  const upper = (code || "").trim().toUpperCase();
  if (!upper) return "";
  const sorted = [...branches].sort((a, b) => b.code.length - a.code.length);
  for (const b of sorted) {
    if (b.code && upper.startsWith(b.code.toUpperCase())) return b.code.toUpperCase();
  }
  const m = upper.match(/^([A-Z]+)/);
  return m ? m[1] : "";
}

export function agentBranchCode(ag: Pick<Agent, "agent_code" | "branch_code">, branches: Pick<Branch, "code">[]): string {
  return detectBranchFromCode(ag.agent_code, branches) || (ag.branch_code || "").trim().toUpperCase();
}

export function directorBodyName(b: Pick<Branch, "body_name_format" | "director_kh" | "director_latin">): string {
  return b.body_name_format === "khmer" && b.director_kh ? b.director_kh : b.director_latin || b.director_kh;
}

export const KHMER_TO_ENGLISH_PROVINCE: Record<string, string> = {
  "មណ្ឌលគិរី": "Mondulkiri",
  "ភ្នំពេញ": "Phnom Penh",
  "កណ្ដាល": "Kandal",
  "កណ្តាល": "Kandal",
  "កំពង់ចាម": "Kampong Cham",
  "កំពង់ឆ្នាំង": "Kampong Chhnang",
  "កំពង់ស្ពឺ": "Kampong Speu",
  "កំពង់ធំ": "Kampong Thom",
  "កំពត": "Kampot",
  "កែប": "Kep",
  "កោះកុង": "Koh Kong",
  "ក្រចេះ": "Kratie",
  "ព្រះវិហារ": "Preah Vihear",
  "ព្រះសីហនុ": "Preah Sihanouk",
  "ព្រៃវែង": "Prey Veng",
  "ពោធិ៍សាត់": "Pursat",
  "រតនគិរី": "Ratanakiri",
  "សៀមរាប": "Siem Reap",
  "ស្ទឹងត្រែង": "Stung Treng",
  "ស្វាយរៀង": "Svay Rieng",
  "តាកែវ": "Takeo",
  "ឧត្តរមានជ័យ": "Oddar Meanchey",
  "ឧត្ដរមានជ័យ": "Oddar Meanchey",
  "ប៉ៃលិន": "Pailin",
  "បន្ទាយមានជ័យ": "Banteay Meanchey",
  "បាត់ដំបង": "Battambang",
  "ត្បូងឃ្មុំ": "Tboung Khmum",
};

/** 3-letter branch code used in STA-MEC-<CODE> and Statement tables (e.g. PNPA -> PNP, MONA -> MON). */
export function getBranchShortCode(code: string): string {
  const upper = (code || "").trim().toUpperCase();
  if (!upper) return "PNP";
  if (upper.length === 4 && upper.endsWith("A")) {
    return upper.slice(0, 3);
  }
  return upper.slice(0, 3);
}

/** Default Metfone Branch Office Addresses & Phone Numbers directory (keyed by 3-letter branch code). */
export const BRANCH_CONTACT_DIRECTORY: Record<string, { address: string; phone: string }> = {
  PNP: {
    address: "House No. 38, Street 606, Boeng Kak Ti Pir Sangkat, Tuol Kouk Khan, Phnom Penh Capital",
    phone: "88168168",
  },
  BAN: {
    address: "Kampong Svay Sangkat, Serei Saophoan Municipality, Banteay Meanchey Province",
    phone: "88168168",
  },
  BAT: {
    address: "Ou Ta Kam Muoy Village, Tuol Ta Aek Sangkat, Battambang Municipality, Battambang Province",
    phone: "88168168",
  },
  CHA: {
    address: "House No. 7, Village 5, Veal Vong Sangkat, Kampong Cham Municipality, Kampong Cham Province",
    phone: "88168168",
  },
  CHH: {
    address: "Village 2, Khsam Sangkat, Kampong Chhnang Municipality, Kampong Chhnang Province",
    phone: "88168168",
  },
  SPE: {
    address: "Krang Pol Tep Village, Roka Thum Sangkat, Chbar Mon Municipality, Kampong Speu Province",
    phone: "88168168",
  },
  THO: {
    address: "House No. 06, Preaek Ta Hu Sangkat, Stueng Saen Municipality, Kampong Thom Province",
    phone: "88168168",
  },
  KAM: {
    address: "National Road 3, Krang Village, Krang Ampil Sangkat, Kampot Municipality, Kampot Province",
    phone: "88168168",
  },
  KAN: {
    address: "House No. 172, Street 21, Ta Khmau Sangkat, Ta Khmau Municipality, Kandal Province",
    phone: "88168168",
  },
  KOH: {
    address: "Street 48, Smach Mean Chey Sangkat, Khemara Phoumin Municipality, Koh Kong Province",
    phone: "88168168",
  },
  KRA: {
    address: "Phsar Veaeng Village, Kracheh Sangkat, Kracheh Municipality, Kratie Province",
    phone: "88168168",
  },
  MON: {
    address: "Spean Mean Chey Sangkat, Saen Monourom Municipality, Mondul Kiri Province",
    phone: "88168168",
  },
  ODD: {
    address: "Doun Kaev Saen Chey Village, Samraong Sangkat, Samraong Municipality, Oddar Meanchey Province",
    phone: "88168168",
  },
  PRE: {
    address: "Village 4, Kampong Leav Sangkat, Prey Veng Municipality, Prey Veng Province",
    phone: "88168168",
  },
  PRH: {
    address: "Andoung Pou Village, Kampong Pranak Sangkat, Preah Vihear Municipality, Preah Vihear Province",
    phone: "88168168",
  },
  PUR: {
    address: "Phteah Prey Sangkat, Pursat Municipality, Pursat Province",
    phone: "88168168",
  },
  ROT: {
    address: "House No. 140, Street 50, Boeng Kansaeng Sangkat, Ban Lung Municipality, Ratanak Kiri Province",
    phone: "88168168",
  },
  SIE: {
    address: "Taksen Khang Tboung Village, Kouk Chak Sangkat, Siem Reap Municipality, Siem Reap Province",
    phone: "88168168",
  },
  SIH: {
    address: "Village 2, Sangkat 4, Preah Sihanouk Municipality, Preah Sihanouk Province",
    phone: "88168168",
  },
  STU: {
    address: "Trapeang Pring Village, Stueng Traeng Sangkat, Stueng Traeng Municipality, Stung Treng Province",
    phone: "88168168",
  },
  SVA: {
    address: "House No. 14, Street 107, Veal Yon Village, Svay Rieng Sangkat, Svay Rieng Municipality, Svay Rieng Province",
    phone: "88168168",
  },
  TAK: {
    address: "Roka Krau Sangkat, Doun Kaev Municipality, Takeo Province",
    phone: "88168168",
  },
};

export function getBranchContact(
  branch?: Pick<Branch, "code" | "province_kh" | "address_en" | "address_kh" | "phone"> | null
): { address: string; phone: string } {
  const shortCode = getBranchShortCode(branch?.code || "PNP");
  const fallback = BRANCH_CONTACT_DIRECTORY[shortCode] || {
    address: `${KHMER_TO_ENGLISH_PROVINCE[(branch?.province_kh || "").trim()] || branch?.province_kh || shortCode} Branch Office, Cambodia`,
    phone: "88168168",
  };
  return {
    address: (branch?.address_en || "").trim() || fallback.address,
    phone: (branch?.phone || "").trim() || fallback.phone,
  };
}

