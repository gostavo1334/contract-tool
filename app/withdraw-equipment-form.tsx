"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  Branch,
  Agent,
  ContractRecord,
  KHMER_TO_ENGLISH_PROVINCE,
  getBranchShortCode,
  getBranchContact,
} from "@/lib/shared";
import { toLatinAddress } from "@/lib/gazetteer";
import {
  ALL_TERMINATION_DOCS,
  EQUIPMENT_GOODS_CATALOG,
  EquipmentGoodsRow,
  EquipmentOtherRow,
  GoodsWithdrawStatus,
  TERMINATION_DOC_OPTIONS,
  TERMINATION_REASONS,
  TerminationDocKey,
  TerminationFormPayload,
  TerminationCalculationResult,
  ToolCondition,
  calculateTerminationFinancials,
  money_words,
  normalizeAgentCode,
  normalizeAgentName,
  normalizePhone,
  normalizeAddress,
  parseTerminationDateParts,
} from "@/lib/termination";

interface Props {
  branches: Branch[];
  agents: Agent[];
  contracts?: ContractRecord[];
  today: string;
  currentUser?: {
    username: string;
    displayName: string;
    role: string;
    branchCode?: string | null;
  } | null;
  onBack: () => void;
}

function formatDateToDDMMYYYY(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  return trimmed;
}

function formatAutoSlashDate(raw: string, prev: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  const isDeleting = raw.length < prev.length;

  if (digits.length === 0) return "";
  if (digits.length === 1) return digits;
  if (digits.length === 2) {
    return isDeleting ? digits : `${digits}/`;
  }
  if (digits.length === 3) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  if (digits.length === 4) {
    return isDeleting
      ? `${digits.slice(0, 2)}/${digits.slice(2)}`
      : `${digits.slice(0, 2)}/${digits.slice(2)}/`;
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

function findOriginalContractDate(
  records: (ContractRecord & { payload?: any })[],
  ag: Agent
): string {
  const codeNorm = normalizeAgentCode(ag.agent_code);
  const matching = records.filter((c) => {
    if (c.payload && c.payload.is_termination) return false;
    const sameId = c.agent_id !== null && c.agent_id === ag.id;
    const sameCode = normalizeAgentCode(c.contract_no || "") === codeNorm;
    return sameId || sameCode;
  });
  if (matching.length === 0) return "";
  // Earliest original contract record (lowest id)
  matching.sort((a, b) => (a.id || 0) - (b.id || 0));
  return formatDateToDDMMYYYY(matching[0].contract_date || matching[0].created_at);
}

type WizardStep = 0 | 1 | 2 | 3 | 4;

const STEPS: { id: WizardStep; label: string }[] = [
  { id: 0, label: "0. Select Docs" },
  { id: 1, label: "1. Agent" },
  { id: 2, label: "2. Details" },
  { id: 3, label: "3. Equipment & Money" },
  { id: 4, label: "4. Review" },
];

function formatConditionLabel(cond: ToolCondition): string {
  switch (cond) {
    case "NEW":
      return "Good / New";
    case "OLD":
      return "Used / Normal";
    case "BROKEN":
      return "Damaged / Broken";
    case "LOST":
      return "Lost";
    case "NOT_RETURNED":
      return "Not Returned";
    default:
      return cond;
  }
}

export default function WithdrawEquipmentForm({
  branches,
  agents,
  contracts = [],
  today,
  currentUser,
  onBack,
}: Props) {
  // Wizard step state (starts on Welcome Screen: step 0)
  const [step, setStep] = useState<WizardStep>(0);

  // Selected document (Welcome Screen single-select radio)
  const [selectedDocs, setSelectedDocs] = useState<TerminationDocKey[]>(["doc02"]);

  const selectSingleDoc = (key: TerminationDocKey) => {
    setSelectedDocs(key === "doc03" ? ["doc03", "doc05"] : [key]);
    setGeneratedResult(null);
    setErrorMsg(null);
  };

  const hasDoc = (key: TerminationDocKey) => selectedDocs.includes(key);
  const isLinkedWithdrawSettlement = hasDoc("doc03") && hasDoc("doc05");
  const needsEquipmentAndMoneyStep =
    hasDoc("doc03") || hasDoc("doc04") || hasDoc("doc05") || hasDoc("doc06");

  const visibleSteps = useMemo<{ id: WizardStep; label: string }[]>(() => {
    if (needsEquipmentAndMoneyStep) {
      return STEPS;
    }
    return [
      { id: 0, label: "0. Select Docs" },
      { id: 1, label: "1. Agent" },
      { id: 2, label: "2. Details" },
      { id: 4, label: "3. Review" },
    ];
  }, [needsEquipmentAndMoneyStep]);

  const getNextStep = (curr: WizardStep): WizardStep => {
    const idx = visibleSteps.findIndex((s) => s.id === curr);
    if (idx >= 0 && idx < visibleSteps.length - 1) {
      return visibleSteps[idx + 1].id;
    }
    return 4;
  };

  const getPrevStep = (curr: WizardStep): WizardStep => {
    const idx = visibleSteps.findIndex((s) => s.id === curr);
    if (idx > 0) {
      return visibleSteps[idx - 1].id;
    }
    return 0;
  };

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  // Step 1: Signer, Dates, Reason & ID Card Photos
  const [branchCode, setBranchCode] = useState<string>(
    currentUser?.branchCode || branches[0]?.code || "PNPA"
  );
  const [terminationDate, setTerminationDate] = useState<string>(today || "");
  const [contractDate, setContractDate] = useState<string>("");
  const [handoverDate, setHandoverDate] = useState<string>("");
  const [reason, setReason] = useState<string>("Agent voluntarily resigns");
  const [customReason, setCustomReason] = useState<string>("");

  // Staff who withdraws equipment (Doc 03)
  const [staffName, setStaffName] = useState<string>("");
  const [staffPosition, setStaffPosition] = useState<string>("");
  const [staffIdNo, setStaffIdNo] = useState<string>("");
  const [staffIdDate, setStaffIdDate] = useState<string>("");
  const [branchAddress, setBranchAddress] = useState<string>("");
  const [branchPhone, setBranchPhone] = useState<string>("");

  // Statement remark (Doc 06)
  const [statementRemark, setStatementRemark] = useState<string>("");

  // Step 2: Party B / Agent
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [agentCode, setAgentCode] = useState<string>("");
  const [agentTitle, setAgentTitle] = useState<string>("Mr.");
  const [agentName, setAgentName] = useState<string>("");
  const [idNo, setIdNo] = useState<string>("");
  const [idDate, setIdDate] = useState<string>("");
  const [phone, setPhone] = useState<string>("");
  const [regAddress, setRegAddress] = useState<string>("");
  const [homeAddress, setHomeAddress] = useState<string>("");

  // Bank
  const [bankName, setBankName] = useState<string>("eMoney");
  const [accountName, setAccountName] = useState<string>("");
  const [accountNo, setAccountNo] = useState<string>("");

  // Step 3: Financial fields & Equipment Handover
  const [baseSecurityDeposit, setBaseSecurityDeposit] = useState<number | string>(50);

  const [printerIssued, setPrinterIssued] = useState<boolean>(true);
  const [printerCondition, setPrinterCondition] = useState<ToolCondition>("NEW");
  const [printerDeduction, setPrinterDeduction] = useState<number | string>(0);

  const [scaleIssued, setScaleIssued] = useState<boolean>(true);
  const [scaleCondition, setScaleCondition] = useState<ToolCondition>("NEW");
  const [scaleDeduction, setScaleDeduction] = useState<number | string>(0);

  const [basketIssued, setBasketIssued] = useState<boolean>(true);
  const [basketCondition, setBasketCondition] = useState<ToolCondition>("NEW");
  const [basketDeduction, setBasketDeduction] = useState<number | string>(0);

  // Equipment/Goods (5 rows) & Other (3 rows) for Doc 03
  const [goodsItems, setGoodsItems] = useState<EquipmentGoodsRow[]>(() =>
    EQUIPMENT_GOODS_CATALOG.map(() => ({
      issued_date: "",
      withdraw_qty: "",
      status: "",
    }))
  );
  const [otherItems, setOtherItems] = useState<EquipmentOtherRow[]>(() => [
    { name: "", unit: "", issued_date: "", withdraw_qty: "", status: "" },
    { name: "", unit: "", issued_date: "", withdraw_qty: "", status: "" },
    { name: "", unit: "", issued_date: "", withdraw_qty: "", status: "" },
  ]);

  const updateGoodsRow = (
    idx: number,
    field: keyof EquipmentGoodsRow,
    value: string
  ) => {
    setGoodsItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === "issued_date") {
          return { ...row, issued_date: formatAutoSlashDate(value, row.issued_date) };
        }
        return { ...row, [field]: value };
      })
    );
  };

  const updateOtherRow = (
    idx: number,
    field: keyof EquipmentOtherRow,
    value: string
  ) => {
    setOtherItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (field === "issued_date") {
          return { ...row, issued_date: formatAutoSlashDate(value, row.issued_date) };
        }
        return { ...row, [field]: value };
      })
    );
  };

  // Custom override for Tool Deduction in Section 4
  const [customDedTool, setCustomDedTool] = useState<number | string | null>(null);

  // Operational Liabilities (Assessment)
  const [assAr, setAssAr] = useState<number | string>(0);
  const [assInventory, setAssInventory] = useState<number | string>(0);
  const [assDamaged, setAssDamaged] = useState<number | string>(0);
  const [assPenalty, setAssPenalty] = useState<number | string>(0);

  // Generation status
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedResult, setGeneratedResult] = useState<any | null>(null);

  const hasValidAgent = selectedAgentId !== null;
  const hasSelectedDocs = selectedDocs.length > 0;

  const goToStep = (target: WizardStep) => {
    if (target > 0 && !hasSelectedDocs) {
      setErrorMsg(
        "សូមជ្រើសរើសឯកសារយ៉ាងតិច ១ ប្រភេទជាមុនសិន (Please select at least 1 document to create)."
      );
      return;
    }
    if (target > 1 && !hasValidAgent) {
      setErrorMsg(
        "សូមស្វែងរក និងជ្រើសរើសកូដភ្នាក់ងារដែលមានក្នុងប្រព័ន្ធជាមុនសិន (Please search and select a valid Agent Code before continuing)."
      );
      return;
    }
    setErrorMsg(null);
    setStep(target);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  // Current branch object
  const currentBranch = useMemo(() => {
    return (
      branches.find((b) => b.code.toUpperCase() === branchCode.toUpperCase()) ||
      branches[0] || {
        code: "PNPA",
        province_kh: "ភ្នំពេញ",
        director_kh: "",
        director_latin: "NGUYEN TRONG TUAN ANH",
        body_name_format: "latin" as const,
        next_seq: 1,
        next_contract_no: "PNPA001",
      }
    );
  }, [branches, branchCode]);

  const branchProvinceEn = useMemo(() => {
    return (
      KHMER_TO_ENGLISH_PROVINCE[(currentBranch.province_kh || "").trim()] ||
      currentBranch.province_kh ||
      currentBranch.code
    );
  }, [currentBranch]);

  const branchShortCode = useMemo(
    () => getBranchShortCode(currentBranch.code),
    [currentBranch.code]
  );

  const dateParts = useMemo(
    () => parseTerminationDateParts(terminationDate),
    [terminationDate]
  );

  // Sync Branch Address & Phone from Branch directory whenever branch changes
  useEffect(() => {
    const contact = getBranchContact(currentBranch);
    setBranchAddress(contact.address);
    setBranchPhone(contact.phone);
  }, [currentBranch]);

  // Resolved termination reason string
  const resolvedReason = useMemo(() => {
    if (reason === "Other (specify)") {
      return customReason.trim() || "Other";
    }
    return reason;
  }, [reason, customReason]);

  // Server-backed quick search (falls back to loaded agents immediately)
  const [remoteAgents, setRemoteAgents] = useState<Agent[] | null>(null);
  useEffect(() => {
    const query = searchQuery.trim();
    if (!query) {
      setRemoteAgents(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/agents?paginated=1&limit=10&q=${encodeURIComponent(query)}`);
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.agents)) {
          setRemoteAgents(data.agents);
        }
      } catch {
        // fallback to local filter
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Filtered agents for quick search
  const filteredAgents = useMemo(() => {
    const query = searchQuery.trim();
    if (!query) return [];
    if (remoteAgents !== null) {
      return remoteAgents.slice(0, 10);
    }
    const q = query.toLowerCase();
    return agents
      .filter((ag) => {
        if (currentUser?.branchCode && ag.branch_code !== currentUser.branchCode) {
          return false;
        }
        return (
          ag.agent_code.toLowerCase().includes(q) ||
          ag.name_latin.toLowerCase().includes(q) ||
          ag.name_kh.toLowerCase().includes(q) ||
          ag.phone.toLowerCase().includes(q)
        );
      })
      .slice(0, 10);
  }, [agents, remoteAgents, searchQuery, currentUser]);

  // Select agent from search and auto-fill original contract date
  const handleSelectAgent = async (ag: Agent) => {
    const normalizedCode = normalizeAgentCode(ag.agent_code);
    setSelectedAgentId(ag.id);
    setAgentCode(normalizedCode);
    setSearchQuery(normalizedCode);
    setAgentName(normalizeAgentName(ag.name_latin || ag.name_kh));
    setIdNo(ag.id_number || "");
    setPhone(normalizePhone(ag.phone || ""));
    const bCode = ag.branch_code || branchCode;
    setBranchCode(bCode);
    const latinAddr = toLatinAddress({
      house_no: ag.house_no,
      street: ag.street,
      village: ag.village,
      commune: ag.commune,
      district: ag.district,
      province: ag.province,
      address_full: ag.address_full,
    });
    const formattedAddr =
      latinAddr || normalizeAddress(ag.address_full || "", bCode, ag.province);
    setRegAddress(formattedAddr);
    setHomeAddress(formattedAddr);
    setBankName(ag.bank_name || "eMoney");
    setAccountName(ag.bank_account_name || ag.name_latin || "");
    setAccountNo(ag.bank_account_no || "");
    setIsSearching(false);

    // 1) Prioritize sign_date from agents table
    const agentSignDate = formatDateToDDMMYYYY(ag.sign_date);
    if (agentSignDate) {
      setContractDate(agentSignDate);
      setHandoverDate(agentSignDate);
      return;
    }

    // 2) Fallback: local lookup from contracts prop, then agent.created_at
    const localDate =
      findOriginalContractDate(contracts as any[], ag) ||
      formatDateToDDMMYYYY(ag.created_at);
    setContractDate(localDate || "");
    setHandoverDate(localDate || "");

    // 3) Remote lookup from /api/contracts for full history match
    try {
      const params = new URLSearchParams();
      if (ag.id) params.set("agent_id", String(ag.id));
      if (normalizedCode) params.set("agent_code", normalizedCode);
      const res = await fetch(`/api/contracts?${params.toString()}`);
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          const remoteDate = findOriginalContractDate(rows, ag);
          if (remoteDate) {
            setContractDate(remoteDate);
            setHandoverDate(remoteDate);
          }
        }
      }
    } catch {
      // Keep local fallback date
    }
  };

  // Sum of tool deductions from table (only for issued equipment)
  const toolsSum = useMemo(() => {
    return (
      (printerIssued ? Number(printerDeduction) || 0 : 0) +
      (scaleIssued ? Number(scaleDeduction) || 0 : 0) +
      (basketIssued ? Number(basketDeduction) || 0 : 0)
    );
  }, [
    printerIssued,
    printerDeduction,
    scaleIssued,
    scaleDeduction,
    basketIssued,
    basketDeduction,
  ]);

  // Build payload
  const currentPayload: TerminationFormPayload = useMemo(() => {
    const activeDedTool = customDedTool !== null ? (Number(customDedTool) || 0) : toolsSum;
    return {
      selected_docs: selectedDocs,
      agent_id: selectedAgentId,
      agent_code: agentCode || "PNPA001",
      branch_code: branchCode,
      termination_date: terminationDate,
      contract_date: contractDate,
      handover_date: handoverDate || contractDate,
      termination_reason: resolvedReason,
      signer: "BRANCH_DIRECTOR",
      staff_name: staffName,
      staff_position: staffPosition,
      staff_id_no: staffIdNo,
      staff_id_date: staffIdDate,
      branch_address: branchAddress,
      branch_phone: branchPhone,
      statement_remark: statementRemark,
      agent_title: agentTitle,
      agent_name: agentName,
      id_no: idNo,
      id_date: idDate || "15/05/2020",
      phone: phone,
      reg_address: regAddress,
      home_address: homeAddress,
      bank_name: bankName,
      account_name: accountName,
      account_no: accountNo,
      base_security_deposit: Number(baseSecurityDeposit) || 0,
      printer_issued: printerIssued,
      printer_condition: printerCondition,
      printer_deduction: printerIssued ? Number(printerDeduction) || 0 : 0,
      scale_issued: scaleIssued,
      scale_condition: scaleCondition,
      scale_deduction: scaleIssued ? Number(scaleDeduction) || 0 : 0,
      basket_issued: basketIssued,
      basket_condition: basketCondition,
      basket_deduction: basketIssued ? Number(basketDeduction) || 0 : 0,
      goods_items: goodsItems,
      other_items: otherItems,
      ded_tool: activeDedTool,
      ass_ar: Number(assAr) || 0,
      ass_inventory: Number(assInventory) || 0,
      ass_damaged: Number(assDamaged) || 0,
      ass_penalty: Number(assPenalty) || 0,
    };
  }, [
    selectedDocs,
    toolsSum,
    customDedTool,
    selectedAgentId,
    agentCode,
    branchCode,
    terminationDate,
    contractDate,
    handoverDate,
    resolvedReason,
    staffName,
    staffPosition,
    staffIdNo,
    staffIdDate,
    branchAddress,
    branchPhone,
    statementRemark,
    agentTitle,
    agentName,
    idNo,
    idDate,
    phone,
    regAddress,
    homeAddress,
    bankName,
    accountName,
    accountNo,
    baseSecurityDeposit,
    printerIssued,
    printerCondition,
    printerDeduction,
    scaleIssued,
    scaleCondition,
    scaleDeduction,
    basketIssued,
    basketCondition,
    basketDeduction,
    goodsItems,
    otherItems,
    assAr,
    assInventory,
    assDamaged,
    assPenalty,
  ]);

  // Real-time calculation result
  const calc: TerminationCalculationResult = useMemo(() => {
    return calculateTerminationFinancials(currentPayload);
  }, [currentPayload]);

  // Handle Condition changes to suggest deductions
  const handlePrinterConditionChange = (c: ToolCondition) => {
    setPrinterCondition(c);
    if (c === "LOST" || c === "NOT_RETURNED") {
      setPrinterDeduction(150);
    } else if (c === "NEW" || c === "OLD") {
      setPrinterDeduction(0);
    }
  };

  const handleScaleConditionChange = (c: ToolCondition) => {
    setScaleCondition(c);
    if (c === "LOST" || c === "NOT_RETURNED") {
      setScaleDeduction(65);
    } else if (c === "NEW" || c === "OLD") {
      setScaleDeduction(0);
    }
  };

  const handleBasketConditionChange = (c: ToolCondition) => {
    setBasketCondition(c);
    if (c === "LOST" || c === "NOT_RETURNED") {
      setBasketDeduction(35);
    } else if (c === "NEW" || c === "OLD") {
      setBasketDeduction(0);
    }
  };

  // Internal Assessment 4-item total (matches Doc 04)
  const internalDeptTotal = useMemo(() => {
    return Number(
      (calc.ded_ar + calc.ass_inventory + calc.ass_damaged + calc.ass_penalty).toFixed(2)
    );
  }, [calc.ded_ar, calc.ass_inventory, calc.ass_damaged, calc.ass_penalty]);

  const internalDeptWords = useMemo(
    () => money_words(internalDeptTotal),
    [internalDeptTotal]
  );

  // Generate Selected Documents
  const handleGenerate = async () => {
    setErrorMsg(null);
    if (selectedDocs.length === 0) {
      setErrorMsg(
        "សូមជ្រើសរើសឯកសារយ៉ាងតិច ១ ប្រភេទ (Please select at least 1 document on Step 0)."
      );
      return;
    }
    if (
      hasDoc("doc03") &&
      (!staffName.trim() || !staffPosition.trim() || !staffIdNo.trim() || !staffIdDate.trim())
    ) {
      setErrorMsg(
        "សូមបំពេញព័ត៌មានបុគ្គលិកប្រមូលសម្ភារៈឲ្យគ្រប់គ្រាន់ (ឈ្មោះ, តួនាទី, លេខអត្តសញ្ញាណប័ណ្ណ, ថ្ងៃចេញ) នៅជំហានទី ៣ មុននឹងបង្កើត Record of Tool and Equipment Withdraw។"
      );
      return;
    }
    setIsGenerating(true);
    try {
      const res = await fetch("/api/withdraw-equipment/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(currentPayload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "បរាជ័យក្នុងការបង្កើតកិច្ចសន្យាបញ្ចប់");
      }
      setGeneratedResult(data);
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to generate termination documents");
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadFile = (base64Data: string, filename: string) => {
    const a = document.createElement("a");
    a.href = base64Data;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="term-wizard-wrap">
      {/* Progress Stepper */}
      <nav className="term-stepper" aria-label="Withdraw Equipment workflow steps">
        {visibleSteps.map((s) => {
          const isActive = step === s.id;
          const isCompleted = step > s.id;
          const isLocked = (s.id > 0 && !hasSelectedDocs) || (s.id > 1 && !hasValidAgent);
          return (
            <button
              key={s.id}
              type="button"
              className={`term-step-btn${isActive ? " active" : ""}${isCompleted ? " completed" : ""}`}
              onClick={() => goToStep(s.id)}
              disabled={isLocked}
              style={isLocked ? { opacity: 0.45, cursor: "not-allowed" } : undefined}
              aria-current={isActive ? "step" : undefined}
            >
              <span className="term-step-bar" />
              <span className="term-step-label">{s.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Currently Filling Contract Banner */}
      {(() => {
        const activeDocs = TERMINATION_DOC_OPTIONS.filter((o) =>
          selectedDocs.includes(o.key)
        );
        if (activeDocs.length === 0) return null;
        const primaryDoc = activeDocs[0];
        return (
          <div
            style={{
              maxWidth: 780,
              margin: "0 auto 16px",
              padding: "11px 16px",
              borderRadius: 10,
              background: "#f0fdfa",
              border: "1px solid #99f6e4",
              borderLeft: "4px solid #0f766e",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <div
                style={{
                  fontSize: "0.72rem",
                  textTransform: "uppercase",
                  letterSpacing: "0.04em",
                  fontWeight: 700,
                  color: "#0f766e",
                  marginBottom: 2,
                }}
              >
                {activeDocs.length > 1
                  ? "កិច្ចសន្យាភ្ជាប់គ្នាកំពុងបំពេញ (Currently Filling Linked Contracts)"
                  : "កិច្ចសន្យាកំពុងបំពេញ (Currently Filling Contract)"}
              </div>
              <div style={{ fontWeight: 700, fontSize: "0.95rem", color: "#0f172a" }}>
                {activeDocs.map((d) => d.en).join(" + ")}{" "}
                <span style={{ fontWeight: 500, color: "#475569", fontSize: "0.86rem" }}>
                  — {activeDocs.map((d) => d.kh).join(" + ")}
                </span>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                className={`badge ${primaryDoc.format === "PDF" ? "badge-old" : "badge-new"}`}
                style={{ fontSize: "0.72rem" }}
              >
                {activeDocs.length > 1
                  ? `${activeDocs.length} × Word (.docx)`
                  : primaryDoc.format === "PDF"
                  ? "PDF · Voffice"
                  : "Word (.docx)"}
              </span>
              {step > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ fontSize: "0.76rem", padding: "4px 10px" }}
                  onClick={() => goToStep(0)}
                >
                  Change
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {/* Error Alert */}
      {errorMsg && (
        <div
          className="alert alert-error"
          style={{ maxWidth: 780, margin: "0 auto 18px" }}
        >
          {errorMsg}
        </div>
      )}

      {/* ============================================================
          STEP 0: Welcome Screen & Document Selection
         ============================================================ */}
      {step === 0 && (
        <div className="term-stage-medium">
          <div className="card" style={{ padding: "26px 28px" }}>
            <div style={{ marginBottom: 18 }}>
              <span className="badge badge-new" style={{ marginBottom: 8, display: "inline-block" }}>
                Withdraw Equipment &amp; Agent Termination
              </span>
              <h2 style={{ margin: "4px 0 12px", fontSize: "1.35rem", color: "var(--text)" }}>
                Welcome Screen
              </h2>
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderLeft: "4px solid var(--primary)",
                  borderRadius: 8,
                  padding: "14px 16px",
                  lineHeight: 1.65,
                  fontSize: "0.9rem",
                  color: "#334155",
                }}
              >
                <p style={{ margin: "0 0 10px" }}>
                  This function is to help you fill the Agent Termination Documents easily, fast, and
                  standard forms. However, this tool does not create any new inform. By using this
                  service, you, yourself must take responsibilities for all information you input.
                </p>
                <p style={{ margin: 0 }}>
                  មុខងារនេះជួយលោកអ្នកបំពេញបែបបទបិទភ្នាក់ងារឲ្យបានឆាប់ និងត្រឹមត្រូវ ។ ប៉ុន្តែមុខងារនេះ
                  មិនបានបង្កើតទិន្នន័យថ្មីឡើយ រាល់លំនាំដើម មិនមែនត្រឹមត្រូវនឹងស្ថានភាពជាក់ស្តែងរបស់ភ្នាក់ងារទេ ។
                  លោកអ្នក ប្រើប្រាស់សេវានេះ គឺលោកអ្នកយល់ព្រមទទួលខុសត្រូវទាំងស្រុង និងដោយខ្លួនឯង
                  ចំពោះព័ត៌មានដែលបានបញ្ចូល ព្រមទាំងឯកសារដែលបានបង្កើត ។
                </p>
              </div>
            </div>

            <div style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 700, fontSize: "0.98rem", color: "var(--text)" }}>
                Please choose which document you want to create (1 document only):
              </div>
              <div style={{ fontSize: "0.88rem", color: "var(--muted)", marginTop: 2 }}>
                សូមជ្រើសរើសប្រភេទឯកសារ ១ ដែលអ្នកចង់បង្កើត
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {TERMINATION_DOC_OPTIONS.filter((opt) => opt.key !== "doc05").map((opt) => {
                const checked = selectedDocs[0] === opt.key;
                const isLinkedOption = opt.key === "doc03";
                return (
                  <label
                    key={opt.key}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      gap: 12,
                      padding: "13px 16px",
                      borderRadius: 10,
                      border: checked ? "1.5px solid var(--primary)" : "1.5px solid #e2e8f0",
                      background: checked ? "#fff8f8" : "#ffffff",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <input
                      type="radio"
                      name="withdraw_doc_select"
                      checked={checked}
                      onChange={() => selectSingleDoc(opt.key)}
                      style={{
                        width: 19,
                        height: 19,
                        marginTop: 2,
                        accentColor: "var(--primary)",
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ flex: 1 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <span style={{ fontWeight: 600, fontSize: "0.95rem", color: "var(--text)" }}>
                          {opt.en}
                          {isLinkedOption && (
                            <span
                              style={{
                                marginLeft: 8,
                                fontSize: "0.76rem",
                                fontWeight: 600,
                                color: "#0f766e",
                                background: "#f0fdfa",
                                border: "1px solid #99f6e4",
                                borderRadius: 999,
                                padding: "2px 8px",
                                verticalAlign: "middle",
                              }}
                            >
                              + Final Deposit Settlement Agreement
                            </span>
                          )}
                        </span>
                        <span
                          className={`badge ${opt.format === "PDF" ? "badge-old" : "badge-new"}`}
                          style={{ fontSize: "0.72rem" }}
                        >
                          {isLinkedOption
                            ? "2 × Word (.docx)"
                            : opt.format === "PDF"
                            ? "PDF · Voffice"
                            : "Word (.docx)"}
                        </span>
                      </div>
                      <div style={{ fontSize: "0.86rem", color: "var(--muted)", marginTop: 3 }}>
                        {opt.kh}
                        {isLinkedOption &&
                          " + កិច្ចព្រមព្រៀងស្តីអំពីចំនួនប្រាក់កក់ត្រូវសងភ្នាក់ងារវិញ"}
                      </div>
                      {isLinkedOption && (
                        <div
                          style={{
                            fontSize: "0.78rem",
                            color: "#0f766e",
                            marginTop: 4,
                          }}
                        >
                          Auto-links equipment &amp; deductions to Final Deposit Settlement Agreement (generates both documents together)
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          STEP 1: Agent, Dates, Reason & Signer
         ============================================================ */}
      {step === 1 && (
        <div className="term-stage-narrow">
          {/* Card 1: Agent Code / Quick Search */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="form-group" style={{ marginBottom: 12 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 4,
                }}
              >
                <label style={{ margin: 0 }}>Agent code (កូដភ្នាក់ងារ / ស្វែងរក Auto-Fill)</label>
                {selectedAgentId && (
                  <span className="badge badge-new" style={{ fontSize: "0.72rem" }}>
                    Auto-filled: {agentName || agentCode}
                  </span>
                )}
              </div>
              <div style={{ position: "relative" }}>
                <input
                  type="text"
                  placeholder="e.g. PNPA001 — វាយកូដ, ឈ្មោះ, ឬលេខទូរស័ព្ទ..."
                  value={searchQuery || agentCode}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    setAgentCode(val);
                    setSelectedAgentId(null);
                    setErrorMsg(null);
                    setIsSearching(true);
                  }}
                  onFocus={() => setIsSearching(true)}
                  onBlur={() => {
                    setTimeout(() => setIsSearching(false), 180);
                  }}
                />
                {!hasValidAgent && searchQuery.trim().length > 0 && filteredAgents.length === 0 && (
                  <div
                    style={{
                      marginTop: 6,
                      fontSize: "0.8rem",
                      color: "#dc2626",
                      fontWeight: 500,
                    }}
                  >
                    រកមិនឃើញកូដភ្នាក់ងារ &ldquo;{searchQuery.trim()}&rdquo; ក្នុងប្រព័ន្ធទេ — មិនអាចបន្តទៅជំហានបន្ទាប់បានទេ (Agent code not found)
                  </div>
                )}
                {isSearching && filteredAgents.length > 0 && (
                  <div
                    style={{
                      position: "absolute",
                      top: "100%",
                      left: 0,
                      right: 0,
                      marginTop: 4,
                      backgroundColor: "#fff",
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      boxShadow: "0 10px 24px rgba(15, 23, 42, 0.12)",
                      zIndex: 50,
                      maxHeight: 240,
                      overflowY: "auto",
                    }}
                  >
                    {filteredAgents.map((ag) => (
                      <div
                        key={ag.id}
                        style={{
                          padding: "10px 14px",
                          borderBottom: "1px solid #f1f5f9",
                          cursor: "pointer",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectAgent(ag);
                        }}
                      >
                        <div>
                          <strong style={{ color: "var(--primary)" }}>{ag.agent_code}</strong>{" "}
                          - {ag.name_latin || ag.name_kh}
                          <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                            {ag.phone} | {ag.province}
                          </div>
                        </div>
                        <span className="btn btn-secondary btn-sm">ជ្រើសរើស</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>សាខាប្រតិបត្តិការ (Branch)</label>
              <select
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value)}
                disabled={Boolean(currentUser?.branchCode)}
              >
                {branches.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.code} - {b.province_kh} (Director: {b.director_latin || b.director_kh})
                  </option>
                ))}
              </select>
              <div
                style={{
                  marginTop: 8,
                  padding: "8px 12px",
                  borderRadius: 8,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  fontSize: "0.78rem",
                  color: "#475569",
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "6px 16px",
                }}
              >
                <span>
                  Header: <strong>METFONE {branchProvinceEn.toUpperCase()} BRANCH</strong>
                </span>
                <span>
                  Date: <strong>{branchProvinceEn}, Date {dateParts.day} Month {dateParts.month} Year {dateParts.year}</strong>
                </span>
                <span>
                  Ref: <strong>STA-MEC-{branchShortCode}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: Dates, Reason & Signer */}
          <div className="card">
            <div className="grid-2" style={{ marginBottom: 14 }}>
              <div className="form-group">
                <label>Termination date (កាលបរិច្ឆេទបញ្ចប់)</label>
                <input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={terminationDate}
                  onChange={(e) => setTerminationDate(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>Original contract date (ថ្ងៃចុះកិច្ចសន្យាដើម)</label>
                <input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={contractDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setContractDate(nextDate);
                    setHandoverDate(nextDate);
                  }}
                />
              </div>
            </div>

            {/* Reason Dropdown */}
            <div className="form-group" style={{ marginBottom: 14 }}>
              <label>Reason (មូលហេតុបញ្ចប់កិច្ចសន្យា)</label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              >
                {TERMINATION_REASONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            {reason === "Other (specify)" && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Specify reason (បញ្ជាក់មូលហេតុផ្សេងទៀត)</label>
                <input
                  type="text"
                  placeholder="Enter termination reason..."
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================
          STEP 2: ២. ព័ត៌មានភ្នាក់ងារ (Party B: Agent Details)
         ============================================================ */}
      {step === 2 && (
        <div className="term-stage-medium">
          <div className="card">
            <div className="section-title">
              <span>២. ព័ត៌មានភ្នាក់ងារ (Party B: Agent Details)</span>
            </div>

            <div className="grid-2" style={{ marginBottom: 14 }}>
              <div className="form-group">
                <label>កូដភ្នាក់ងារ (Agent Code)</label>
                <input
                  type="text"
                  placeholder="PNPA001"
                  value={agentCode}
                  onChange={(e) => setAgentCode(e.target.value)}
                  onBlur={() => setAgentCode(normalizeAgentCode(agentCode))}
                />
              </div>

              <div className="form-group">
                <label>ឈ្មោះភ្នាក់ងារ (Agent Name - Latin)</label>
                <div style={{ display: "flex", gap: 8 }}>
                  <select
                    style={{ width: 90, flexShrink: 0 }}
                    value={agentTitle}
                    onChange={(e) => setAgentTitle(e.target.value)}
                  >
                    <option value="Mr.">Mr.</option>
                    <option value="Mrs.">Mrs.</option>
                    <option value="Ms.">Ms.</option>
                  </select>
                  <input
                    type="text"
                    value={agentName}
                    placeholder="Seng Dyna"
                    onChange={(e) => setAgentName(e.target.value)}
                    onBlur={() => setAgentName(normalizeAgentName(agentName))}
                  />
                </div>
              </div>
            </div>

            <div className="grid-3" style={{ marginBottom: 14 }}>
              <div className="form-group">
                <label>អត្តសញ្ញាណប័ណ្ណ (ID Card No.)</label>
                <input
                  type="text"
                  value={idNo}
                  onChange={(e) => setIdNo(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>ថ្ងៃចេញប័ណ្ណ (ID Issue Date)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="DD/MM/YYYY"
                  value={idDate}
                  onChange={(e) => setIdDate(formatAutoSlashDate(e.target.value, idDate))}
                />
              </div>

              <div className="form-group">
                <label>លេខទូរស័ព្ទ (Contact Phone)</label>
                <input
                  type="text"
                  placeholder="097..."
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  onBlur={() => setPhone(normalizePhone(phone))}
                />
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: 14 }}>
              <label>អាសយដ្ឋានទីតាំងភ្នាក់ងារ (Registered Operational Address — Latin)</label>
              <input
                type="text"
                placeholder="Popeal Khae Village, Dei Edth Commune, Kien Svay District, Kandal Province"
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                onBlur={() =>
                  setRegAddress(
                    /[\u1780-\u17FF]/.test(regAddress)
                      ? toLatinAddress({ address_full: regAddress, province: currentBranch.province_kh })
                      : normalizeAddress(regAddress, branchCode, currentBranch.province_kh)
                  )
                }
              />
            </div>

            <div className="form-group" style={{ marginBottom: 20 }}>
              <label>អាសយដ្ឋានផ្ទះផ្ទាល់ខ្លួន (Permanent Residence Address — Latin)</label>
              <input
                type="text"
                placeholder="Popeal Khae Village, Dei Edth Commune, Kien Svay District, Kandal Province"
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
                onBlur={() =>
                  setHomeAddress(
                    /[\u1780-\u17FF]/.test(homeAddress)
                      ? toLatinAddress({ address_full: homeAddress, province: currentBranch.province_kh })
                      : normalizeAddress(homeAddress, branchCode, currentBranch.province_kh)
                  )
                }
              />
            </div>

            <div className="section-title" style={{ marginTop: 8, fontSize: "0.95rem" }}>
              <span>គណនីធនាគារសម្រាប់បង្វិលប្រាក់ (Refund Bank Account)</span>
            </div>

            <div className="grid-3">
              <div className="form-group">
                <label>ឈ្មោះធនាគារ (Bank)</label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>ឈ្មោះម្ចាស់គណនី (Account Name)</label>
                <input
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>លេខគណនី (Account No.)</label>
                <input
                  type="text"
                  value={accountNo}
                  onChange={(e) => setAccountNo(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          STEP 3: Combined Doc 03 (Tool Handover), Doc 04 (Internal Audit),
                  and Doc 05 (Final Settlement)
         ============================================================ */}
      {step === 3 && (
        <div className="term-stage-wide">
          {/* Section 3: Equipment Handover Inspection (Doc 03, Doc 05, Doc 06) */}
          {(hasDoc("doc03") || hasDoc("doc05") || hasDoc("doc06")) && (
          <div className="card" style={{ marginBottom: 18 }}>
            <div className="section-title">
              <span>៣. ការដកហូតសម្ភារៈ និងឧបករណ៍ (Doc 03: Tool Handover)</span>
              <span className="badge badge-old">Ded: ${calc.ded_tool.toFixed(2)}</span>
            </div>

            {/* Staff Who Withdraws Equipment (Required for Doc 03) */}
            {hasDoc("doc03") && (
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                  borderRadius: 10,
                  padding: "14px 16px",
                  marginBottom: 16,
                }}
              >
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "0.92rem",
                    color: "var(--text)",
                    marginBottom: 10,
                  }}
                >
                  ព័ត៌មានអ្នកទៅប្រមូលសម្ភារៈ និងសាខា (Staff Withdrawing Equipment &amp; Branch Contact)
                </div>

                <div className="grid-2" style={{ marginBottom: 10 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>
                      Name of Staff who withdraw equipment (ឈ្មោះអ្នកទៅប្រមូលសម្ភារៈ) <span className="req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Sok Dara"
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>
                      Position (តួនាទី) <span className="req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Sales Staff / Operation Staff"
                      value={staffPosition}
                      onChange={(e) => setStaffPosition(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid-2" style={{ marginBottom: 10 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>
                      ID Card Number (លេខអត្តសញ្ញាណប័ណ្ណ) <span className="req">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 010203040"
                      value={staffIdNo}
                      onChange={(e) => setStaffIdNo(e.target.value)}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>
                      ID Card Issued Date (ថ្ងៃចេញអត្តសញ្ញាណប័ណ្ណ) <span className="req">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={10}
                      placeholder="DD/MM/YYYY"
                      value={staffIdDate}
                      onChange={(e) =>
                        setStaffIdDate(formatAutoSlashDate(e.target.value, staffIdDate))
                      }
                    />
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Branch Address (អាសយដ្ឋានសាខា — Auto from list)</label>
                    <input
                      type="text"
                      value={branchAddress}
                      onChange={(e) => setBranchAddress(e.target.value)}
                    />
                  </div>

                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Branch Phone Number (លេខទូរស័ព្ទសាខា — Auto from list)</label>
                    <input
                      type="text"
                      value={branchPhone}
                      onChange={(e) => setBranchPhone(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="form-group" style={{ marginBottom: 14, maxWidth: 320 }}>
              <label>
                ថ្ងៃប្រគល់ទទួលឧបករណ៍ និងសំភារៈ (Handover Date)
              </label>
              <input
                type="text"
                placeholder="DD/MM/YYYY"
                value={handoverDate}
                onChange={(e) => setHandoverDate(e.target.value)}
              />
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>ឧបករណ៍ (Equipment)</th>
                    <th style={{ textAlign: "center" }}>បានប្រគល់?</th>
                    <th>ស្ថានភាពដកហូត</th>
                    <th style={{ textAlign: "right" }}>កាត់កង ($)</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Printer */}
                  <tr>
                    <td>
                      <strong>Xprinter Thermal Printer</strong>
                      <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>
                        តម្លៃដើម: $150.00
                      </div>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={printerIssued}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setPrinterIssued(checked);
                          if (!checked) setPrinterDeduction(0);
                        }}
                        style={{ width: 18, height: 18, accentColor: "var(--primary)" }}
                      />
                    </td>
                    <td>
                      <select
                        value={printerCondition}
                        disabled={!printerIssued}
                        onChange={(e) =>
                          handlePrinterConditionChange(e.target.value as ToolCondition)
                        }
                        style={{ fontSize: "0.84rem", padding: "6px 10px" }}
                      >
                        <option value="NEW">Good / New ($0)</option>
                        <option value="OLD">Used / Normal ($0)</option>
                        <option value="BROKEN">Damaged / Broken</option>
                        <option value="LOST">Lost ($150)</option>
                        <option value="NOT_RETURNED">Not Returned ($150)</option>
                      </select>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        disabled={!printerIssued}
                        value={printerDeduction}
                        onChange={(e) => setPrinterDeduction(e.target.value)}
                        style={{
                          width: 96,
                          textAlign: "right",
                          fontSize: "0.86rem",
                          padding: "6px 8px",
                        }}
                      />
                    </td>
                  </tr>

                  {/* Scale */}
                  <tr>
                    <td>
                      <strong>30 kg Mechanical Scale</strong>
                      <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>
                        តម្លៃដើម: $65.00
                      </div>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={scaleIssued}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setScaleIssued(checked);
                          if (!checked) setScaleDeduction(0);
                        }}
                        style={{ width: 18, height: 18, accentColor: "var(--primary)" }}
                      />
                    </td>
                    <td>
                      <select
                        value={scaleCondition}
                        disabled={!scaleIssued}
                        onChange={(e) =>
                          handleScaleConditionChange(e.target.value as ToolCondition)
                        }
                        style={{ fontSize: "0.84rem", padding: "6px 10px" }}
                      >
                        <option value="NEW">Good / New ($0)</option>
                        <option value="OLD">Used / Normal ($0)</option>
                        <option value="BROKEN">Damaged / Broken</option>
                        <option value="LOST">Lost ($65)</option>
                        <option value="NOT_RETURNED">Not Returned ($65)</option>
                      </select>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        disabled={!scaleIssued}
                        value={scaleDeduction}
                        onChange={(e) => setScaleDeduction(e.target.value)}
                        style={{
                          width: 96,
                          textAlign: "right",
                          fontSize: "0.86rem",
                          padding: "6px 8px",
                        }}
                      />
                    </td>
                  </tr>

                  {/* Basket */}
                  <tr>
                    <td>
                      <strong>Delivery Plastic Basket</strong>
                      <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>
                        តម្លៃដើម: $35.00
                      </div>
                    </td>
                    <td style={{ textAlign: "center" }}>
                      <input
                        type="checkbox"
                        checked={basketIssued}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setBasketIssued(checked);
                          if (!checked) setBasketDeduction(0);
                        }}
                        style={{ width: 18, height: 18, accentColor: "var(--primary)" }}
                      />
                    </td>
                    <td>
                      <select
                        value={basketCondition}
                        disabled={!basketIssued}
                        onChange={(e) =>
                          handleBasketConditionChange(e.target.value as ToolCondition)
                        }
                        style={{ fontSize: "0.84rem", padding: "6px 10px" }}
                      >
                        <option value="NEW">Good / New ($0)</option>
                        <option value="OLD">Used / Normal ($0)</option>
                        <option value="BROKEN">Damaged / Broken</option>
                        <option value="LOST">Lost ($35)</option>
                        <option value="NOT_RETURNED">Not Returned ($35)</option>
                      </select>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        disabled={!basketIssued}
                        value={basketDeduction}
                        onChange={(e) => setBasketDeduction(e.target.value)}
                        style={{
                          width: 96,
                          textAlign: "right",
                          fontSize: "0.86rem",
                          padding: "6px 8px",
                        }}
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Equipment / Goods Table (Doc 03) */}
            {hasDoc("doc03") && (
              <>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "0.94rem",
                    color: "var(--text)",
                    marginTop: 20,
                    marginBottom: 10,
                  }}
                >
                  ឧបករណ៍ / ទំនិញ (Equipment / Goods)
                </div>
                <div className="table-wrap" style={{ marginBottom: 18 }}>
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: 42, textAlign: "center" }}>ល.រ</th>
                        <th>Equipment / ឧបករណ៍មូលដ្ឋាន</th>
                        <th style={{ width: 100, textAlign: "center" }}>Unit / ឯកតា</th>
                        <th style={{ width: 132 }}>Issued date / ថ្ងៃចេញ</th>
                        <th style={{ width: 112 }}>Withdraw Qty / ចំនួនដក</th>
                        <th style={{ width: 140 }}>Status / ស្ថានភាព</th>
                      </tr>
                    </thead>
                    <tbody>
                      {EQUIPMENT_GOODS_CATALOG.map((item, idx) => {
                        const row = goodsItems[idx] || {
                          issued_date: "",
                          withdraw_qty: "",
                          status: "" as GoodsWithdrawStatus,
                        };
                        return (
                          <tr key={item.index}>
                            <td style={{ textAlign: "center", fontWeight: 600 }}>{item.index}</td>
                            <td>
                              <strong>{item.en}</strong>
                              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                                {item.kh}
                              </div>
                            </td>
                            <td style={{ textAlign: "center", fontSize: "0.84rem" }}>
                              {item.unit}
                            </td>
                            <td>
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={10}
                                placeholder="DD/MM/YYYY"
                                value={row.issued_date}
                                onChange={(e) =>
                                  updateGoodsRow(idx, "issued_date", e.target.value)
                                }
                                style={{ fontSize: "0.84rem", padding: "6px 8px" }}
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                inputMode="numeric"
                                placeholder="0"
                                value={row.withdraw_qty}
                                onChange={(e) =>
                                  updateGoodsRow(idx, "withdraw_qty", e.target.value)
                                }
                                style={{
                                  fontSize: "0.84rem",
                                  padding: "6px 8px",
                                  textAlign: "right",
                                }}
                              />
                            </td>
                            <td>
                              <select
                                value={row.status}
                                onChange={(e) =>
                                  updateGoodsRow(idx, "status", e.target.value)
                                }
                                style={{ fontSize: "0.84rem", padding: "6px 8px" }}
                              >
                                <option value="">-- Select --</option>
                                <option value="GOOD">Good</option>
                                <option value="NOT_GOOD">Not good</option>
                              </select>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Other Equipment Table (Doc 03) */}
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "0.94rem",
                    color: "var(--text)",
                    marginBottom: 10,
                  }}
                >
                  ផ្សេងៗ (Other — Optional)
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: 42, textAlign: "center" }}>ល.រ</th>
                        <th>Equipment / ឧបករណ៍មូលដ្ឋាន</th>
                        <th style={{ width: 105 }}>Unit / ឯកតា</th>
                        <th style={{ width: 132 }}>Issued date / ថ្ងៃចេញ</th>
                        <th style={{ width: 112 }}>Withdraw Qty / ចំនួនដក</th>
                        <th style={{ width: 140 }}>Status / ស្ថានភាព</th>
                      </tr>
                    </thead>
                    <tbody>
                      {otherItems.map((row, idx) => (
                        <tr key={idx}>
                          <td style={{ textAlign: "center", fontWeight: 600 }}>{idx + 1}</td>
                          <td>
                            <input
                              type="text"
                              placeholder="Item name..."
                              value={row.name}
                              onChange={(e) => updateOtherRow(idx, "name", e.target.value)}
                              style={{ fontSize: "0.84rem", padding: "6px 8px" }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              placeholder="Piece"
                              value={row.unit}
                              onChange={(e) => updateOtherRow(idx, "unit", e.target.value)}
                              style={{ fontSize: "0.84rem", padding: "6px 8px" }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={10}
                              placeholder="DD/MM/YYYY"
                              value={row.issued_date}
                              onChange={(e) =>
                                updateOtherRow(idx, "issued_date", e.target.value)
                              }
                              style={{ fontSize: "0.84rem", padding: "6px 8px" }}
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={row.withdraw_qty}
                              onChange={(e) =>
                                updateOtherRow(idx, "withdraw_qty", e.target.value)
                              }
                              style={{
                                fontSize: "0.84rem",
                                padding: "6px 8px",
                                textAlign: "right",
                              }}
                            />
                          </td>
                          <td>
                            <select
                              value={row.status}
                              onChange={(e) => updateOtherRow(idx, "status", e.target.value)}
                              style={{ fontSize: "0.84rem", padding: "6px 8px" }}
                            >
                              <option value="">-- Select --</option>
                              <option value="GOOD">Good</option>
                              <option value="NOT_GOOD">Not good</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {isLinkedWithdrawSettlement && (
                  <div
                    style={{
                      marginTop: 16,
                      padding: "10px 14px",
                      borderRadius: 8,
                      background: "#f0fdfa",
                      border: "1px solid #99f6e4",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                      fontSize: "0.84rem",
                      color: "#0f766e",
                    }}
                  >
                    <span>
                      <strong>Linked to Final Deposit Settlement:</strong> Issued Equipment{" "}
                      <strong>${calc.issued_equip_total.toFixed(2)}</strong> · Tool Deductions{" "}
                      <strong>-${calc.ded_tool.toFixed(2)}</strong>
                    </span>
                    <span style={{ fontWeight: 700 }}>
                      Net Equipment Value: $
                      {(calc.issued_equip_total - calc.ded_tool).toFixed(2)} ↓
                    </span>
                  </div>
                )}
              </>
            )}
          </div>
          )}

          {/* Section 4: Internal Assessment Liabilities (Doc 04 ONLY) */}
          {hasDoc("doc04") && (
          <div className="card" style={{ marginBottom: 18 }}>
            <div className="section-title">
              <span>៤. Internal Assessment of Outstanding Liabilities &amp; Damage (Doc 04)</span>
              <span className="badge badge-old">Total: ${internalDeptTotal.toFixed(2)}</span>
            </div>

            {/* Voffice PDF Notice */}
            <div
              style={{
                background: "#fffbeb",
                border: "1px solid #f59e0b",
                borderLeft: "4px solid #d97706",
                borderRadius: 8,
                padding: "12px 14px",
                marginBottom: 16,
                fontSize: "0.86rem",
                color: "#92400e",
                lineHeight: 1.55,
              }}
            >
              <div style={{ fontWeight: 700 }}>
                This document will be save in pdf and signed on Voffice
              </div>
              <div>
                ឯកសារនេះ នឹងត្រូវរក្សាក្នុងទម្រង់ pdf ហើយចុះហត្ថលេខាតាមប្រព័ន្ធ Voffice
              </div>
            </div>

            {/* 4-Item Internal Assessment Table */}
            <div className="table-wrap" style={{ marginBottom: 14 }}>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 52, textAlign: "center" }}>No.</th>
                    <th>Assessment Item / Description</th>
                    <th>Assessing Department</th>
                    <th style={{ textAlign: "right", width: 150 }}>Amount (USD)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>1</td>
                    <td>
                      <strong>Unpaid AR / Outstanding Sales Invoices</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        បំណុល AR / COD មិនទាន់ទូទាត់
                      </div>
                    </td>
                    <td>Finance Department</td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={assAr}
                        onChange={(e) => setAssAr(e.target.value)}
                        style={{ width: 116, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>2</td>
                    <td>
                      <strong>Inventory Loss &amp; Shortage Value</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        ទំនិញបាត់បង់ / ខ្វះស្តុក
                      </div>
                    </td>
                    <td>General Planning Department</td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={assInventory}
                        onChange={(e) => setAssInventory(e.target.value)}
                        style={{ width: 116, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>3</td>
                    <td>
                      <strong>Damaged Goods &amp; Compensation Cost</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        ទំនិញខូចខាត និងសំណង
                      </div>
                    </td>
                    <td>Operation Department</td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={assDamaged}
                        onChange={(e) => setAssDamaged(e.target.value)}
                        style={{ width: 116, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>4</td>
                    <td>
                      <strong>Contractual Breach Fines / Penalties</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        ពិន័យកិច្ចសន្យា
                      </div>
                    </td>
                    <td>Business Department</td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={assPenalty}
                        onChange={(e) => setAssPenalty(e.target.value)}
                        style={{ width: 116, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr style={{ background: "#f8fafc", fontWeight: 700 }}>
                    <td style={{ textAlign: "center" }}>TOTAL</td>
                    <td colSpan={2}>TOTAL INTERNAL DEDUCTION CLAIM</td>
                    <td style={{ textAlign: "right", color: "var(--primary)" }}>
                      ${internalDeptTotal.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Optional Equipment Deduction Override (feeds Doc 05) */}
            <div className="form-group" style={{ marginBottom: 12 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 4,
                }}
              >
                <label style={{ margin: 0, fontSize: "0.84rem" }}>
                  Equipment / Tool Deduction Override (for Final Settlement — auto: ${toolsSum.toFixed(2)})
                </label>
                {customDedTool !== null && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: "0.75rem", padding: "3px 8px" }}
                    onClick={() => setCustomDedTool(null)}
                  >
                    Reset (${toolsSum.toFixed(2)})
                  </button>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                value={customDedTool !== null ? customDedTool : toolsSum}
                onChange={(e) => setCustomDedTool(e.target.value)}
                placeholder="0.00"
                style={{ maxWidth: 240 }}
              />
            </div>

            <div
              style={{
                fontSize: "0.82rem",
                color: "var(--muted)",
                background: "#f8fafc",
                padding: "10px 14px",
                borderRadius: 6,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <span>
                Total amount in words: <em>{internalDeptWords}</em>
              </span>
              <strong style={{ color: "var(--text)" }}>
                Total: ${internalDeptTotal.toFixed(2)}
              </strong>
            </div>
          </div>
          )}

          {/* Section 5: Financial Reconciliation & Net Refund (Doc 05 & Doc 06 only) */}
          {(hasDoc("doc05") || hasDoc("doc06")) && (
          <div
            className="card"
            style={{
              backgroundColor: "#fffbfa",
              borderColor: "var(--primary-border)",
            }}
          >
            <div className="section-title">
              <span>
                {hasDoc("doc06")
                  ? "៥. ការទូទាត់ប្រាក់កក់ចុងក្រោយ & Statement (Doc 05 & Statement)"
                  : "៥. ការទូទាត់ប្រាក់កក់ចុងក្រោយ (Doc 05: Final Deposit Settlement Agreement)"}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                {isLinkedWithdrawSettlement && (
                  <span
                    className="badge"
                    style={{
                      background: "#f0fdfa",
                      color: "#0f766e",
                      border: "1px solid #99f6e4",
                    }}
                  >
                    Auto-linked from Doc 03
                  </span>
                )}
                <span className="badge badge-new">STA-MEC-{branchShortCode}</span>
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>ប្រាក់កក់សុវត្ថិភាពសាច់ប្រាក់ដើម (Base Cash Deposit $)</label>
                <input
                  type="number"
                  step="0.01"
                  value={baseSecurityDeposit}
                  onChange={(e) => setBaseSecurityDeposit(e.target.value)}
                />
              </div>
              {hasDoc("doc06") && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Statement Remark (កំណត់សម្គាល់លើ Statement — Optional)</label>
                  <input
                    type="text"
                    placeholder="Optional remark..."
                    value={statementRemark}
                    onChange={(e) => setStatementRemark(e.target.value)}
                  />
                </div>
              )}
            </div>

            {/* I. DEPOSIT & DEDUCTION SUMMARY Table (Direct Input for Items 1, 2, 3) */}
            <div className="table-wrap" style={{ marginBottom: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 64, textAlign: "center" }}>Item</th>
                    <th>Description</th>
                    <th style={{ width: 170, textAlign: "right" }}>Amount (USD)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr style={{ background: "#f8fafc" }}>
                    <td style={{ textAlign: "center", fontWeight: 700 }}>A</td>
                    <td>
                      <strong>INITIAL SECURITY DEPOSIT PAID</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                        Base Cash (${calc.base_security_deposit.toFixed(2)}) + Issued Equipment ($
                        {calc.issued_equip_total.toFixed(2)})
                      </div>
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 700 }}>
                      ${calc.initial_deposit.toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>1</td>
                    <td>
                      <strong>Less: Equipment / Tool Depreciation &amp; Damage</strong>
                      {customDedTool !== null && (
                        <div style={{ marginTop: 4 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ fontSize: "0.72rem", padding: "2px 8px" }}
                            onClick={() => setCustomDedTool(null)}
                          >
                            Reset to Equipment Table (${toolsSum.toFixed(2)})
                          </button>
                        </div>
                      )}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={customDedTool !== null ? customDedTool : toolsSum}
                        onChange={(e) => setCustomDedTool(e.target.value)}
                        style={{ width: 120, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>2</td>
                    <td>
                      <strong>Less: Outstanding Accounts Receivable / Unpaid Invoices</strong>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={assAr}
                        onChange={(e) => setAssAr(e.target.value)}
                        style={{ width: 120, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr>
                    <td style={{ textAlign: "center", fontWeight: 600 }}>3</td>
                    <td>
                      <strong>Less: Goods Shortage, Damage &amp; Penalty Costs</strong>
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={
                          Number(assInventory || 0) +
                          Number(assDamaged || 0) +
                          Number(assPenalty || 0)
                        }
                        onChange={(e) => {
                          setAssInventory(e.target.value);
                          setAssDamaged(0);
                          setAssPenalty(0);
                        }}
                        style={{ width: 120, textAlign: "right", padding: "6px 8px" }}
                      />
                    </td>
                  </tr>
                  <tr style={{ background: "#f8fafc", fontWeight: 700 }}>
                    <td style={{ textAlign: "center" }}>B</td>
                    <td>TOTAL DEDUCTIONS (1 + 2 + 3)</td>
                    <td style={{ textAlign: "right" }}>${calc.ded_total.toFixed(2)}</td>
                  </tr>
                  <tr
                    style={{
                      background: calc.net_refund >= 0 ? "#f0fdf4" : "#fef2f2",
                      color: calc.net_refund >= 0 ? "#166534" : "#991b1b",
                      fontWeight: 700,
                      fontSize: "1.02rem",
                    }}
                  >
                    <td style={{ textAlign: "center" }}>C</td>
                    <td>NET FINAL REFUNDABLE AMOUNT TO AGENT (A - B)</td>
                    <td style={{ textAlign: "right" }}>${calc.net_refund.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div
              style={{
                fontSize: "0.84rem",
                color: "#475569",
                background: "#ffffff",
                border: "1px solid #fed7aa",
                borderRadius: 6,
                padding: "10px 14px",
              }}
            >
              <strong>Net Balance Amount in Words:</strong> <em>{calc.net_words}</em>
            </div>
          </div>
          )}
        </div>
      )}

      {/* ============================================================
          STEP 4: Review & Generate Documents
         ============================================================ */}
      {step === 4 && (
        <div className="term-stage-wide">
          {/* Generated Results Banner */}
          {generatedResult && (
            <div
              className="card"
              style={{
                background: "#ffffff",
                borderColor: "var(--primary)",
                borderLeft: "5px solid var(--primary)",
                marginBottom: 20,
                padding: 22,
                boxShadow: "0 4px 16px rgba(0,0,0,0.06)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 6,
                    }}
                  >
                    <span
                      className="badge badge-new"
                      style={{ fontSize: "0.8rem", padding: "4px 8px" }}
                    >
                      ជោគជ័យ (Success)
                    </span>
                    <h3
                      style={{
                        color: "var(--primary)",
                        margin: 0,
                        fontSize: "1.15rem",
                        fontWeight: 700,
                      }}
                    >
                      បានបង្កើតឯកសារបញ្ចប់កិច្ចសន្យាដោយជោគជ័យ
                    </h3>
                  </div>
                  <p style={{ margin: 0, color: "var(--text)", fontSize: "0.9rem" }}>
                    ភ្នាក់ងារ:{" "}
                    <strong>{generatedResult.normalizedPayload.agent_code}</strong> -{" "}
                    {generatedResult.normalizedPayload.agent_name} | Net Refund:{" "}
                    <strong style={{ color: "var(--primary)" }}>
                      ${generatedResult.calc.net_refund.toFixed(2)}
                    </strong>{" "}
                    ({generatedResult.calc.net_words})
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ fontSize: "0.95rem", padding: "10px 22px", fontWeight: 600 }}
                  onClick={() =>
                    downloadFile(generatedResult.zip_base64, generatedResult.zip_filename)
                  }
                >
                  ទាញយកឯកសារទាំងអស់ (ZIP)
                </button>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 10,
                  marginTop: 16,
                }}
              >
                {generatedResult.id_card_pdf_base64 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      textAlign: "left",
                      padding: "10px 14px",
                      height: "auto",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                      borderColor: "#dc2626",
                    }}
                    onClick={() =>
                      downloadFile(
                        generatedResult.id_card_pdf_base64,
                        generatedResult.id_card_pdf_filename
                      )
                    }
                  >
                    <span style={{ fontWeight: 600, color: "#dc2626" }}>
                      01 Agent ID Card (PDF)
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      PDF (.pdf) - Uploaded Photo ID
                    </span>
                  </button>
                )}

                {generatedResult.doc02_base64 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      textAlign: "left",
                      padding: "10px 14px",
                      height: "auto",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                    }}
                    onClick={() =>
                      downloadFile(
                        generatedResult.doc02_base64,
                        generatedResult.doc02_filename
                      )
                    }
                  >
                    <span style={{ fontWeight: 600, color: "var(--primary)" }}>
                      Agent Termination Agreement
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      Word (.docx) - Branch Director
                    </span>
                  </button>
                )}

                {generatedResult.doc03_base64 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      textAlign: "left",
                      padding: "10px 14px",
                      height: "auto",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                    }}
                    onClick={() =>
                      downloadFile(
                        generatedResult.doc03_base64,
                        generatedResult.doc03_filename
                      )
                    }
                  >
                    <span style={{ fontWeight: 600, color: "var(--primary)" }}>
                      Record of Tool &amp; Equipment Withdraw
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      Word (.docx) - Handover Inspection
                    </span>
                  </button>
                )}

                {generatedResult.doc04_base64 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      textAlign: "left",
                      padding: "10px 14px",
                      height: "auto",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                    }}
                    onClick={() =>
                      downloadFile(
                        generatedResult.doc04_base64,
                        generatedResult.doc04_filename
                      )
                    }
                  >
                    <span style={{ fontWeight: 600, color: "var(--primary)" }}>
                      Internal Assessment
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      Word (.docx) - Liabilities Audit
                    </span>
                  </button>
                )}

                {generatedResult.doc05_base64 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      textAlign: "left",
                      padding: "10px 14px",
                      height: "auto",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                    }}
                    onClick={() =>
                      downloadFile(
                        generatedResult.doc05_base64,
                        generatedResult.doc05_filename
                      )
                    }
                  >
                    <span style={{ fontWeight: 600, color: "var(--primary)" }}>
                      Final Deposit Settlement Agreement
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      Word (.docx) - Deposit Refund
                    </span>
                  </button>
                )}

                {generatedResult.doc06_base64 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{
                      textAlign: "left",
                      padding: "10px 14px",
                      height: "auto",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                      borderColor: "#059669",
                    }}
                    onClick={() =>
                      downloadFile(
                        generatedResult.doc06_base64,
                        generatedResult.doc06_filename
                      )
                    }
                  >
                    <span style={{ fontWeight: 600, color: "#059669" }}>
                      Statement (STA-MEC-{branchShortCode})
                    </span>
                    <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                      Word (.docx) - Request to Terminate &amp; Refund
                    </span>
                  </button>
                )}
              </div>

              {generatedResult.doc04_base64 && (
                <div
                  style={{
                    marginTop: 12,
                    padding: "10px 12px",
                    borderRadius: 8,
                    background: "#fffbeb",
                    border: "1px solid #fcd34d",
                    fontSize: "0.82rem",
                    color: "#92400e",
                  }}
                >
                  <strong>Internal Assessment:</strong> This document will be save in pdf and signed
                  on Voffice — ឯកសារនេះ នឹងត្រូវរក្សាក្នុងទម្រង់ pdf ហើយចុះហត្ថលេខាតាមប្រព័ន្ធ Voffice
                </div>
              )}
            </div>
          )}

          {/* Review Block 0: Selected Documents */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="section-title">
              <span>0. Selected Documents ({selectedDocs.length})</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => goToStep(0)}
              >
                Edit
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {TERMINATION_DOC_OPTIONS.filter((o) => selectedDocs.includes(o.key)).map((o) => (
                <span
                  key={o.key}
                  className={`badge ${o.format === "PDF" ? "badge-old" : "badge-new"}`}
                  style={{ padding: "5px 10px", fontSize: "0.8rem" }}
                >
                  ✓ {o.en} ({o.format})
                </span>
              ))}
            </div>
          </div>

          {/* Review Block 1: Termination Info & Signer */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="section-title">
              <span>1. Agent Termination & Signer</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => goToStep(1)}
              >
                Edit
              </button>
            </div>
            <div className="term-review-grid">
              <div className="term-review-item">
                <span className="term-review-label">Branch (សាខា)</span>
                <span className="term-review-value">
                  {currentBranch.code} - {currentBranch.province_kh}
                </span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Reason (មូលហេតុ)</span>
                <span className="term-review-value">{resolvedReason}</span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Termination Date</span>
                <span className="term-review-value">{terminationDate || "-"}</span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Original Contract Date</span>
                <span className="term-review-value">{contractDate || "-"}</span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Doc 02 Signer (Fixed)</span>
                <span className="term-review-value">
                  Branch Director ({currentBranch.director_latin || currentBranch.director_kh})
                </span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Docs 03, 04, 05 Signer</span>
                <span className="term-review-value">
                  Branch Director ({currentBranch.director_latin || currentBranch.director_kh})
                </span>
              </div>
            </div>
          </div>

          {/* Review Block 2: Party B / Agent Details */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="section-title">
              <span>2. ព័ត៌មានភ្នាក់ងារ (Party B: Agent Details)</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => goToStep(2)}
              >
                Edit
              </button>
            </div>
            <div className="term-review-grid">
              <div className="term-review-item">
                <span className="term-review-label">Agent Code</span>
                <span className="term-review-value">{currentPayload.agent_code}</span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Agent Name</span>
                <span className="term-review-value">
                  {agentName ? `${agentTitle} ${agentName}` : "-"}
                </span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">ID Card No. & Issue Date</span>
                <span className="term-review-value">
                  {idNo || "-"} {idDate ? `(${idDate})` : ""}
                </span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Contact Phone</span>
                <span className="term-review-value">{phone || "-"}</span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Registered Operational Address</span>
                <span className="term-review-value">{regAddress || "-"}</span>
              </div>
              <div className="term-review-item">
                <span className="term-review-label">Permanent Residence Address</span>
                <span className="term-review-value">{homeAddress || "-"}</span>
              </div>
              <div className="term-review-item" style={{ gridColumn: "1 / -1" }}>
                <span className="term-review-label">Refund Bank Account</span>
                <span className="term-review-value">
                  {bankName || "-"} | {accountName || "-"} | {accountNo || "-"}
                </span>
              </div>
            </div>
          </div>

          {/* Review Block 3: Equipment, Internal Audit & Final Settlement */}
          {needsEquipmentAndMoneyStep && (
          <div className="card">
            <div className="section-title">
              <span>3. Equipment, Internal Audit & Final Settlement</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => goToStep(3)}
              >
                Edit
              </button>
            </div>

            {hasDoc("doc03") && (
              <div className="term-review-grid" style={{ marginBottom: 14 }}>
                <div className="term-review-item">
                  <span className="term-review-label">Staff Withdrawing Equipment</span>
                  <span className="term-review-value">
                    {staffName || <em style={{ color: "#dc2626" }}>Required — please fill in Step 3</em>}
                  </span>
                </div>
                <div className="term-review-item">
                  <span className="term-review-label">Position (តួនាទី)</span>
                  <span className="term-review-value">{staffPosition || "-"}</span>
                </div>
                <div className="term-review-item">
                  <span className="term-review-label">Staff ID Card &amp; Issue Date</span>
                  <span className="term-review-value">
                    {staffIdNo || "-"} {staffIdDate ? `(${staffIdDate})` : ""}
                  </span>
                </div>
                <div className="term-review-item">
                  <span className="term-review-label">Branch Phone</span>
                  <span className="term-review-value">{branchPhone || "-"}</span>
                </div>
                <div className="term-review-item" style={{ gridColumn: "1 / -1" }}>
                  <span className="term-review-label">Branch Address</span>
                  <span className="term-review-value">{branchAddress || "-"}</span>
                </div>
              </div>
            )}

            {(hasDoc("doc03") || hasDoc("doc05") || hasDoc("doc06")) && (
            <>
            <div className="term-review-item" style={{ marginBottom: 12 }}>
              <span className="term-review-label">
                Tool Handover Date (ថ្ងៃប្រគល់ទទួលឧបករណ៍)
              </span>
              <span className="term-review-value">{handoverDate || contractDate || "-"}</span>
            </div>

            <div className="table-wrap" style={{ marginBottom: 16 }}>
              <table>
                <thead>
                  <tr>
                    <th>Equipment</th>
                    <th>Status</th>
                    <th>Condition</th>
                    <th style={{ textAlign: "right" }}>Deduction ($)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Xprinter Thermal Printer ($150)</td>
                    <td>{printerIssued ? "Issued" : "Not Issued"}</td>
                    <td>{printerIssued ? formatConditionLabel(printerCondition) : "N/A"}</td>
                    <td style={{ textAlign: "right" }}>
                      ${(Number(printerDeduction) || 0).toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td>30 kg Mechanical Scale ($65)</td>
                    <td>{scaleIssued ? "Issued" : "Not Issued"}</td>
                    <td>{scaleIssued ? formatConditionLabel(scaleCondition) : "N/A"}</td>
                    <td style={{ textAlign: "right" }}>
                      ${(Number(scaleDeduction) || 0).toFixed(2)}
                    </td>
                  </tr>
                  <tr>
                    <td>Delivery Plastic Basket ($35)</td>
                    <td>{basketIssued ? "Issued" : "Not Issued"}</td>
                    <td>{basketIssued ? formatConditionLabel(basketCondition) : "N/A"}</td>
                    <td style={{ textAlign: "right" }}>
                      ${(Number(basketDeduction) || 0).toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            </>
            )}

            {(hasDoc("doc04") || hasDoc("doc05") || hasDoc("doc06")) && (
            <div
              style={{
                background: "#fffbfa",
                border: "1px solid var(--primary-border)",
                borderRadius: 8,
                padding: 16,
                fontSize: "0.9rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>A. INITIAL SECURITY DEPOSIT (Base + Issued Equipment):</strong>
                <strong>${calc.initial_deposit.toFixed(2)}</strong>
              </div>
              <div
                style={{
                  paddingLeft: 12,
                  color: "var(--muted)",
                  fontSize: "0.8rem",
                  marginBottom: 8,
                }}
              >
                Base Cash: ${calc.base_security_deposit.toFixed(2)} + Issued Tools: $
                {calc.issued_equip_total.toFixed(2)}
              </div>

              <div
                style={{
                  borderTop: "1px dashed #e2e8f0",
                  paddingTop: 8,
                  marginBottom: 4,
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>1. Equipment Deduction (Ded_tool):</span>
                <span>-${calc.ded_tool.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>2. Unpaid AR / COD (Ded_ar):</span>
                <span>-${calc.ded_ar.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>3. Inventory Shortage:</span>
                <span>-${calc.ass_inventory.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>4. Damaged Goods:</span>
                <span>-${calc.ass_damaged.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span>5. Contract Penalty:</span>
                <span>-${calc.ass_penalty.toFixed(2)}</span>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  borderTop: "1px solid #cbd5e1",
                  paddingTop: 8,
                  fontWeight: 600,
                }}
              >
                <span>B. TOTAL DEDUCTIONS:</span>
                <span>${calc.ded_total.toFixed(2)}</span>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginTop: 12,
                  padding: "12px 14px",
                  background: calc.net_refund >= 0 ? "#f0fdf4" : "#fef2f2",
                  borderRadius: 6,
                  color: calc.net_refund >= 0 ? "#166534" : "#991b1b",
                  fontSize: "1.08rem",
                  fontWeight: 700,
                }}
              >
                <span>C. NET FINAL REFUNDABLE AMOUNT (A - B):</span>
                <span>${calc.net_refund.toFixed(2)}</span>
              </div>

              <div
                style={{
                  marginTop: 8,
                  fontSize: "0.82rem",
                  color: "#64748b",
                  fontStyle: "italic",
                }}
              >
                &ldquo;{calc.net_words}&rdquo;
              </div>
            </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* Fixed Bottom Navigation Footer */}
      <div className="term-footer-bar">
        <div className="term-footer-inner">
          {step === 0 ? (
            <button type="button" className="btn btn-secondary" onClick={onBack}>
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => goToStep(getPrevStep(step))}
            >
              Back
            </button>
          )}

          {step < 4 ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={(step === 0 && !hasSelectedDocs) || (step === 1 && !hasValidAgent)}
              style={
                (step === 0 && !hasSelectedDocs) || (step === 1 && !hasValidAgent)
                  ? { opacity: 0.5, cursor: "not-allowed" }
                  : undefined
              }
              onClick={() => goToStep(getNextStep(step))}
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={isGenerating}
              onClick={handleGenerate}
            >
              {isGenerating
                ? "កំពុងបង្កើតឯកសារ..."
                : `Generate Selected (${selectedDocs.length})`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
