"use client";

import React, { useState, useMemo, useEffect } from "react";
import { Branch, Agent, ContractRecord } from "@/lib/shared";
import { toLatinAddress } from "@/lib/gazetteer";
import {
  TERMINATION_REASONS,
  TerminationFormPayload,
  TerminationCalculationResult,
  TerminationPhotoItem,
  ToolCondition,
  calculateTerminationFinancials,
  normalizeAgentCode,
  normalizeAgentName,
  normalizePhone,
  normalizeAddress,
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

function compressImageFile(file: File): Promise<TerminationPhotoItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const maxDim = 1600;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxDim || h > maxDim) {
          const scale = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve({
            dataUrl: String(reader.result),
            width: w,
            height: h,
            name: file.name,
          });
          return;
        }
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve({ dataUrl, width: w, height: h, name: file.name });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

type WizardStep = 1 | 2 | 3 | 4;

const STEPS: { id: WizardStep; label: string }[] = [
  { id: 1, label: "1. Agent" },
  { id: 2, label: "2. Details" },
  { id: 3, label: "3. Equipment & money" },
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

export default function TerminationForm({
  branches,
  agents,
  contracts = [],
  today,
  currentUser,
  onBack,
}: Props) {
  // Wizard step state
  const [step, setStep] = useState<WizardStep>(1);

  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  // Step 1: Signer, Dates, Reason & ID Card Photos
  const [branchCode, setBranchCode] = useState<string>(
    currentUser?.branchCode || branches[0]?.code || "PNPA"
  );
  const [terminationDate, setTerminationDate] = useState<string>(today || "");
  const [contractDate, setContractDate] = useState<string>("");
  const [handoverDate, setHandoverDate] = useState<string>(today || "");
  const [reason, setReason] = useState<string>("Agent voluntarily resigns");
  const [customReason, setCustomReason] = useState<string>("");
  const [signer, setSigner] = useState<"BRANCH_DIRECTOR" | "VGD">("BRANCH_DIRECTOR");
  const [vgdName, setVgdName] = useState<string>("NGUYEN TRONG TUAN ANH");
  const [vgdTitle, setVgdTitle] = useState<string>("Vice General Director");
  const [idCardPhotos, setIdCardPhotos] = useState<TerminationPhotoItem[]>([]);
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);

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
  const [baseSecurityDeposit, setBaseSecurityDeposit] = useState<number | string>(250);

  const [printerIssued, setPrinterIssued] = useState<boolean>(true);
  const [printerCondition, setPrinterCondition] = useState<ToolCondition>("NEW");
  const [printerDeduction, setPrinterDeduction] = useState<number | string>(0);

  const [scaleIssued, setScaleIssued] = useState<boolean>(true);
  const [scaleCondition, setScaleCondition] = useState<ToolCondition>("NEW");
  const [scaleDeduction, setScaleDeduction] = useState<number | string>(0);

  const [basketIssued, setBasketIssued] = useState<boolean>(true);
  const [basketCondition, setBasketCondition] = useState<ToolCondition>("NEW");
  const [basketDeduction, setBasketDeduction] = useState<number | string>(0);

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

  const goToStep = (target: WizardStep) => {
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

    // 1) Immediate local lookup from contracts prop, fallback to agent.created_at
    const localDate =
      findOriginalContractDate(contracts as any[], ag) ||
      formatDateToDDMMYYYY(ag.created_at);
    if (localDate) {
      setContractDate(localDate);
    }

    // 2) Remote lookup from /api/contracts for full history match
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
          }
        }
      }
    } catch {
      // Keep local fallback date
    }
  };

  // Handle ID Card Photo Upload
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingPhotos(true);
    setErrorMsg(null);
    try {
      const processed: TerminationPhotoItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (!f.type.startsWith("image/")) continue;
        const item = await compressImageFile(f);
        processed.push(item);
      }
      if (processed.length > 0) {
        setIdCardPhotos((prev) => [...prev, ...processed]);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to process ID card photo");
    } finally {
      setIsUploadingPhotos(false);
      e.target.value = "";
    }
  };

  const handleRemovePhoto = (idx: number) => {
    setIdCardPhotos((prev) => prev.filter((_, i) => i !== idx));
  };

  // Sum of tool deductions from table
  const toolsSum = useMemo(() => {
    return (
      (Number(printerDeduction) || 0) +
      (Number(scaleDeduction) || 0) +
      (Number(basketDeduction) || 0)
    );
  }, [printerDeduction, scaleDeduction, basketDeduction]);

  // Build payload
  const currentPayload: TerminationFormPayload = useMemo(() => {
    const activeDedTool = customDedTool !== null ? (Number(customDedTool) || 0) : toolsSum;
    return {
      agent_id: selectedAgentId,
      agent_code: agentCode || "PNPA001",
      branch_code: branchCode,
      termination_date: terminationDate,
      contract_date: contractDate,
      handover_date: handoverDate || terminationDate,
      termination_reason: resolvedReason,
      id_card_photos: idCardPhotos,
      signer: signer,
      vgd_name: vgdName,
      vgd_title: vgdTitle,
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
      printer_deduction: Number(printerDeduction) || 0,
      scale_issued: scaleIssued,
      scale_condition: scaleCondition,
      scale_deduction: Number(scaleDeduction) || 0,
      basket_issued: basketIssued,
      basket_condition: basketCondition,
      basket_deduction: Number(basketDeduction) || 0,
      ded_tool: activeDedTool,
      ass_ar: Number(assAr) || 0,
      ass_inventory: Number(assInventory) || 0,
      ass_damaged: Number(assDamaged) || 0,
      ass_penalty: Number(assPenalty) || 0,
    };
  }, [
    toolsSum,
    customDedTool,
    selectedAgentId,
    agentCode,
    branchCode,
    terminationDate,
    contractDate,
    handoverDate,
    resolvedReason,
    idCardPhotos,
    signer,
    vgdName,
    vgdTitle,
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

  // Generate All Documents
  const handleGenerate = async () => {
    setErrorMsg(null);
    setIsGenerating(true);
    try {
      const res = await fetch("/api/termination/generate", {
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
      {/* 4-Step Progress Stepper */}
      <nav className="term-stepper" aria-label="Termination workflow steps">
        {STEPS.map((s) => {
          const isActive = step === s.id;
          const isCompleted = step > s.id;
          const isLocked = s.id > 1 && !hasValidAgent;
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
                  onChange={(e) => setContractDate(e.target.value)}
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
              <div className="form-group" style={{ marginBottom: 14 }}>
                <label>Specify reason (បញ្ជាក់មូលហេតុផ្សេងទៀត)</label>
                <input
                  type="text"
                  placeholder="Enter termination reason..."
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                />
              </div>
            )}

            {/* Who signs the refund agreement */}
            <div className="form-group" style={{ marginBottom: 12 }}>
              <label>Who signs the refund agreement (អ្នកចុះហត្ថលេខា Docs 03, 04, 05)</label>
              <div className="term-signer-toggle">
                <button
                  type="button"
                  className={`term-signer-btn${signer === "BRANCH_DIRECTOR" ? " active" : ""}`}
                  onClick={() => setSigner("BRANCH_DIRECTOR")}
                >
                  Branch Director
                </button>
                <button
                  type="button"
                  className={`term-signer-btn${signer === "VGD" ? " active" : ""}`}
                  onClick={() => setSigner("VGD")}
                >
                  Vice General Director
                </button>
              </div>
            </div>

            {signer === "VGD" && (
              <div
                style={{
                  background: "#f8fafc",
                  padding: 12,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  marginBottom: 12,
                }}
              >
                <div className="grid-2">
                  <div className="form-group">
                    <label>ឈ្មោះ VGD (VGD Name)</label>
                    <input
                      type="text"
                      value={vgdName}
                      onChange={(e) => setVgdName(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label>តួនាទី VGD (VGD Title)</label>
                    <input
                      type="text"
                      value={vgdTitle}
                      onChange={(e) => setVgdTitle(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            )}

            <p style={{ margin: 0, fontSize: "0.8rem", color: "var(--muted)" }}>
              The Termination Agreement (Doc 02) is always signed by the Branch Director (
              <strong>{currentBranch.director_latin || currentBranch.director_kh}</strong>).
            </p>
          </div>

          {/* Card 3: Photo ID Upload (Exported as PDF) */}
          <div className="card" style={{ marginTop: 16 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 6,
                }}
              >
                <label style={{ margin: 0 }}>
                  Photo ID (រូបភាពអត្តសញ្ញាណប័ណ្ណ — Exported as PDF)
                </label>
                {idCardPhotos.length > 0 && (
                  <span className="badge badge-new" style={{ fontSize: "0.74rem" }}>
                    {idCardPhotos.length} {idCardPhotos.length === 1 ? "photo" : "photos"} attached
                  </span>
                )}
              </div>

              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  padding: "18px 14px",
                  border: "1.5px dashed #cbd5e1",
                  borderRadius: 10,
                  background: "#f8fafc",
                  cursor: "pointer",
                  textAlign: "center",
                  transition: "border-color 0.15s ease",
                }}
              >
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handlePhotoUpload}
                  style={{ display: "none" }}
                />
                <span style={{ fontWeight: 600, color: "var(--primary)", fontSize: "0.9rem" }}>
                  {isUploadingPhotos
                    ? "កំពុងបញ្ចូលរូបភាព..."
                    : "+ បន្ថែមរូបភាពអត្តសញ្ញាណប័ណ្ណ (Upload Photo ID)"}
                </span>
                <span style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                  JPG, PNG, or WebP — will be automatically exported as an ID Card PDF file
                </span>
              </label>

              {idCardPhotos.length > 0 && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(110px, 1fr))",
                    gap: 10,
                    marginTop: 12,
                  }}
                >
                  {idCardPhotos.map((photo, idx) => (
                    <div
                      key={idx}
                      style={{
                        position: "relative",
                        border: "1px solid #e2e8f0",
                        borderRadius: 8,
                        overflow: "hidden",
                        background: "#fff",
                      }}
                    >
                      <img
                        src={photo.dataUrl}
                        alt={photo.name || `ID Photo ${idx + 1}`}
                        style={{
                          width: "100%",
                          height: 92,
                          objectFit: "cover",
                          display: "block",
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        title="Remove photo"
                        style={{
                          position: "absolute",
                          top: 4,
                          right: 4,
                          width: 22,
                          height: 22,
                          borderRadius: "50%",
                          border: "none",
                          background: "rgba(15, 23, 42, 0.72)",
                          color: "#fff",
                          fontSize: "0.8rem",
                          lineHeight: 1,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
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
                  placeholder="DD/MM/YYYY"
                  value={idDate}
                  onChange={(e) => setIdDate(e.target.value)}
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
          {/* Section 3: Equipment Handover Inspection (Doc 03) */}
          <div className="card" style={{ marginBottom: 18 }}>
            <div className="section-title">
              <span>៣. ការដកហូតសម្ភារៈ និងឧបករណ៍ (Doc 03: Tool Handover)</span>
              <span className="badge badge-old">Ded: ${calc.ded_tool.toFixed(2)}</span>
            </div>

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
                        onChange={(e) => setPrinterIssued(e.target.checked)}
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
                        onChange={(e) => setScaleIssued(e.target.checked)}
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
                        onChange={(e) => setBasketIssued(e.target.checked)}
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
          </div>

          {/* Section 4: Internal Assessment Liabilities (Doc 04) */}
          <div className="card" style={{ marginBottom: 18 }}>
            <div className="section-title">
              <span>៤. សវនកម្មបំណុលប្រតិបត្តិការ (Doc 04: Internal Audit)</span>
              <span className="badge badge-old">Liabilities: ${calc.ass_total.toFixed(2)}</span>
            </div>

            <div className="form-group" style={{ marginBottom: 14 }}>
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
                <label style={{ margin: 0 }}>
                  <strong>១. កាត់កងឧបករណ៍ / សម្ភារៈ (1. Tool / Equipment Deduction $)</strong>
                </label>
                {customDedTool !== null && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: "0.75rem", padding: "3px 8px" }}
                    onClick={() => setCustomDedTool(null)}
                  >
                    កំណត់ឡើងវិញតាមតារាងឧបករណ៍ (${toolsSum.toFixed(2)})
                  </button>
                )}
              </div>
              <input
                type="number"
                step="0.01"
                value={customDedTool !== null ? customDedTool : toolsSum}
                onChange={(e) => setCustomDedTool(e.target.value)}
                placeholder="0.00"
              />
              <div style={{ fontSize: "0.76rem", color: "var(--muted)", marginTop: 4 }}>
                {customDedTool !== null
                  ? "អ្នកបានកែប្រែចំនួននេះដោយផ្ទាល់ (Custom deduction override)"
                  : `គណនាស្វ័យប្រវត្តិតាមតារាងឧបករណ៍ខាងលើ ($${toolsSum.toFixed(2)}) — អ្នកអាចចុចកែប្រែចំនួននេះដោយផ្ទាល់បាន`}
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 12 }}>
              <div className="form-group">
                <label>២. បំណុល AR / COD មិនទាន់ទូទាត់ (2. Unpaid AR $)</label>
                <input
                  type="number"
                  step="0.01"
                  value={assAr}
                  onChange={(e) => setAssAr(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>៣. ទំនិញបាត់បង់ (3. Inventory Shortage $)</label>
                <input
                  type="number"
                  step="0.01"
                  value={assInventory}
                  onChange={(e) => setAssInventory(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2" style={{ marginBottom: 14 }}>
              <div className="form-group">
                <label>៤. ទំនិញខូចខាត (4. Damaged Goods $)</label>
                <input
                  type="number"
                  step="0.01"
                  value={assDamaged}
                  onChange={(e) => setAssDamaged(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>៥. ពិន័យកិច្ចសន្យា (5. Contract Penalty $)</label>
                <input
                  type="number"
                  step="0.01"
                  value={assPenalty}
                  onChange={(e) => setAssPenalty(e.target.value)}
                />
              </div>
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
                Audited Liabilities in Words: <em>{calc.ass_total_words}</em>
              </span>
              <strong style={{ color: "var(--text)" }}>
                Total: ${calc.ass_total.toFixed(2)}
              </strong>
            </div>
          </div>

          {/* Section 5: Financial Reconciliation & Net Refund (Doc 05) */}
          <div
            className="card"
            style={{
              backgroundColor: "#fffbfa",
              borderColor: "var(--primary-border)",
            }}
          >
            <div className="section-title">
              <span>៥. ការទូទាត់ប្រាក់កក់ចុងក្រោយ (Doc 05: Final Settlement)</span>
            </div>

            <div className="form-group" style={{ marginBottom: 14 }}>
              <label>ប្រាក់កក់សុវត្ថិភាពសាច់ប្រាក់ដើម (Base Cash Deposit $)</label>
              <input
                type="number"
                step="0.01"
                value={baseSecurityDeposit}
                onChange={(e) => setBaseSecurityDeposit(e.target.value)}
              />
            </div>

            <div
              style={{
                background: "#ffffff",
                border: "1px solid #fed7aa",
                borderRadius: 8,
                padding: 16,
                fontSize: "0.9rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>A. INITIAL SECURITY DEPOSIT (Base + Equipment):</strong>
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
                <span>1. Less: Equipment Depreciation (Ded_tool):</span>
                <span>-${calc.ded_tool.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>2. Less: Outstanding AR / COD (Ded_ar):</span>
                <span>-${calc.ded_ar.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span>3. Less: Goods Shortage, Damage & Penalty:</span>
                <span>-${calc.ded_goods.toFixed(2)}</span>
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
                <span>B. TOTAL DEDUCTIONS (1 + 2 + 3):</span>
                <span>${calc.ded_total.toFixed(2)}</span>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginTop: 12,
                  padding: "10px 12px",
                  background: calc.net_refund >= 0 ? "#f0fdf4" : "#fef2f2",
                  borderRadius: 6,
                  color: calc.net_refund >= 0 ? "#166534" : "#991b1b",
                  fontSize: "1.05rem",
                  fontWeight: 700,
                }}
              >
                <span>C. NET FINAL REFUNDABLE AMOUNT (A - B):</span>
                <span>${calc.net_refund.toFixed(2)}</span>
              </div>

              <div
                style={{
                  marginTop: 8,
                  fontSize: "0.8rem",
                  color: "#64748b",
                  fontStyle: "italic",
                }}
              >
                &ldquo;{calc.net_words}&rdquo;
              </div>
            </div>
          </div>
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
                    02 Termination Agreement
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                    Word (.docx) - Branch Director
                  </span>
                </button>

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
                    03 Tool Withdraw Report
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                    Word (.docx) - Handover Inspection
                  </span>
                </button>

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
                    04 Internal Assessment
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                    Word (.docx) - Liabilities Audit
                  </span>
                </button>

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
                    05 Final Settlement
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                    Word (.docx) - Deposit Refund
                  </span>
                </button>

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
                      generatedResult.sta_report_base64,
                      generatedResult.sta_report_filename
                    )
                  }
                >
                  <span style={{ fontWeight: 600, color: "#059669" }}>
                    STA Excel Summary
                  </span>
                  <span style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                    Excel (.xlsx) - Full Audit Sheet
                  </span>
                </button>
              </div>
            </div>
          )}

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
                  {signer === "VGD"
                    ? `${vgdTitle} (${vgdName})`
                    : `Branch Director (${currentBranch.director_latin || currentBranch.director_kh})`}
                </span>
              </div>
              <div className="term-review-item" style={{ gridColumn: "1 / -1" }}>
                <span className="term-review-label">Photo ID (PDF Export)</span>
                <span className="term-review-value">
                  {idCardPhotos.length > 0
                    ? `${idCardPhotos.length} photo(s) attached — will be exported as ID Card PDF`
                    : "None uploaded"}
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

            <div className="term-review-item" style={{ marginBottom: 12 }}>
              <span className="term-review-label">
                Tool Handover Date (ថ្ងៃប្រគល់ទទួលឧបករណ៍)
              </span>
              <span className="term-review-value">{handoverDate || terminationDate || "-"}</span>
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
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation Footer */}
      <div className="term-footer-bar">
        <div className="term-footer-inner">
          {step === 1 ? (
            <button type="button" className="btn btn-secondary" onClick={onBack}>
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => goToStep((step - 1) as WizardStep)}
            >
              Back
            </button>
          )}

          {step < 4 ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={step === 1 && !hasValidAgent}
              style={
                step === 1 && !hasValidAgent
                  ? { opacity: 0.5, cursor: "not-allowed" }
                  : undefined
              }
              onClick={() => goToStep((step + 1) as WizardStep)}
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
              {isGenerating ? "កំពុងបង្កើតឯកសារ..." : "Generate Documents"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
