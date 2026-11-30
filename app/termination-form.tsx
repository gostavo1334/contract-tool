"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Branch, Agent } from "@/lib/shared";
import {
  TerminationFormPayload,
  TerminationCalculationResult,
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
  today: string;
  currentUser?: {
    username: string;
    displayName: string;
    role: string;
    branchCode?: string | null;
  } | null;
  onBack: () => void;
}

export default function TerminationForm({
  branches,
  agents,
  today,
  currentUser,
  onBack,
}: Props) {
  // Search state
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);

  // Signer & Dates
  const [branchCode, setBranchCode] = useState<string>(
    currentUser?.branchCode || branches[0]?.code || "PNPA"
  );
  const [terminationDate, setTerminationDate] = useState<string>(today || "");
  const [contractDate, setContractDate] = useState<string>("01/01/2025");
  const [signer, setSigner] = useState<"BRANCH_DIRECTOR" | "VGD">("BRANCH_DIRECTOR");
  const [vgdName, setVgdName] = useState<string>("NGUYEN TRONG TUAN ANH");
  const [vgdTitle, setVgdTitle] = useState<string>("Vice General Director");

  // Party B / Agent
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [agentCode, setAgentCode] = useState<string>("PNPA001");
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

  // Financial fields
  const [baseSecurityDeposit, setBaseSecurityDeposit] = useState<number | string>(250);

  // Equipment Handover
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

  // Filtered agents for quick search
  const filteredAgents = useMemo(() => {
    if (!searchQuery.trim()) return [];
    const q = searchQuery.toLowerCase().trim();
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
  }, [agents, searchQuery, currentUser]);

  // Select agent from search
  const handleSelectAgent = (ag: Agent) => {
    setSelectedAgentId(ag.id);
    setAgentCode(normalizeAgentCode(ag.agent_code));
    setAgentName(normalizeAgentName(ag.name_latin || ag.name_kh));
    setIdNo(ag.id_number || "");
    setPhone(normalizePhone(ag.phone || ""));
    const bCode = ag.branch_code || branchCode;
    setBranchCode(bCode);
    const pp = bCode.toUpperCase().startsWith("PNP");
    setRegAddress(normalizeAddress(ag.address_full || "", bCode, ag.province));
    setHomeAddress(normalizeAddress(ag.address_full || "", bCode, ag.province));
    setBankName(ag.bank_name || "eMoney");
    setAccountName(ag.bank_account_name || ag.name_latin || "");
    setAccountNo(ag.bank_account_no || "");
    setIsSearching(false);
    setSearchQuery("");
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
      agent_code: agentCode,
      branch_code: branchCode,
      termination_date: terminationDate,
      contract_date: contractDate,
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
    <div style={{ maxWidth: 1100, margin: "0 auto", paddingBottom: 60 }}>
      {/* Top Banner / Navigation */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 20,
          background: "#fff",
          padding: "16px 20px",
          borderRadius: 12,
          boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
        }}
      >
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onBack}
            style={{ marginRight: 12 }}
          >
            ត្រឡប់ក្រោយ (Back)
          </button>
          <span style={{ fontSize: "1.2rem", fontWeight: 700, color: "var(--primary)" }}>
            បញ្ចប់កិច្ចសន្យាភ្នាក់ងារ (Agent Termination Document Generator)
          </span>
        </div>
        <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
          បង្កើតរបាយការណ៍កិច្ចសន្យា ៤ ច្បាប់ + STA Report
        </div>
      </div>

      {errorMsg && (
        <div
          className="card"
          style={{
            background: "#fee2e2",
            borderColor: "#ef4444",
            color: "#b91c1c",
            marginBottom: 20,
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Generated Results Banner */}
      {generatedResult && (
        <div
          className="card"
          style={{
            background: "#ffffff",
            borderColor: "var(--primary)",
            borderLeft: "5px solid var(--primary)",
            marginBottom: 24,
            padding: 24,
            boxShadow: "0 4px 16px rgba(0,0,0,0.06)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                <span className="badge badge-new" style={{ fontSize: "0.8rem", padding: "4px 8px" }}>
                  ជោគជ័យ (Success)
                </span>
                <h3 style={{ color: "var(--primary)", margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>
                  បានបង្កើតឯកសារបញ្ចប់កិច្ចសន្យាដោយជោគជ័យ
                </h3>
              </div>
              <p style={{ margin: 0, color: "var(--text)", fontSize: "0.9rem" }}>
                ភ្នាក់ងារ: <strong>{generatedResult.normalizedPayload.agent_code}</strong> -{" "}
                {generatedResult.normalizedPayload.agent_name} | Net Refund:{" "}
                <strong style={{ color: "var(--primary)" }}>${generatedResult.calc.net_refund.toFixed(2)}</strong> (
                {generatedResult.calc.net_words})
              </p>
            </div>
            <button
              className="btn btn-primary"
              style={{
                fontSize: "0.95rem",
                padding: "10px 22px",
                fontWeight: 600,
              }}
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
              gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
              gap: 12,
              marginTop: 18,
            }}
          >
            <button
              className="btn btn-secondary btn-sm"
              style={{ textAlign: "left", padding: "10px 14px", height: "auto" }}
              onClick={() =>
                downloadFile(generatedResult.doc02_base64, generatedResult.doc02_filename)
              }
            >
              <div style={{ fontWeight: 600, color: "var(--primary)", marginBottom: 2 }}>
                02 Termination Agreement
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Word (.docx) - Branch Director</div>
            </button>

            <button
              className="btn btn-secondary btn-sm"
              style={{ textAlign: "left", padding: "10px 14px", height: "auto" }}
              onClick={() =>
                downloadFile(generatedResult.doc03_base64, generatedResult.doc03_filename)
              }
            >
              <div style={{ fontWeight: 600, color: "var(--primary)", marginBottom: 2 }}>
                03 Tool Withdraw Report
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Word (.docx) - Handover Inspection</div>
            </button>

            <button
              className="btn btn-secondary btn-sm"
              style={{ textAlign: "left", padding: "10px 14px", height: "auto" }}
              onClick={() =>
                downloadFile(generatedResult.doc04_base64, generatedResult.doc04_filename)
              }
            >
              <div style={{ fontWeight: 600, color: "var(--primary)", marginBottom: 2 }}>
                04 Internal Assessment
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Word (.docx) - Liabilities Audit</div>
            </button>

            <button
              className="btn btn-secondary btn-sm"
              style={{ textAlign: "left", padding: "10px 14px", height: "auto" }}
              onClick={() =>
                downloadFile(generatedResult.doc05_base64, generatedResult.doc05_filename)
              }
            >
              <div style={{ fontWeight: 600, color: "var(--primary)", marginBottom: 2 }}>
                05 Final Settlement
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Word (.docx) - Deposit Refund</div>
            </button>

            <button
              className="btn btn-secondary btn-sm"
              style={{ textAlign: "left", padding: "10px 14px", height: "auto" }}
              onClick={() =>
                downloadFile(generatedResult.sta_report_base64, generatedResult.sta_report_filename)
              }
            >
              <div style={{ fontWeight: 600, color: "#059669", marginBottom: 2 }}>
                STA Excel Summary
              </div>
              <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>Excel (.xlsx) - Full Audit Sheet</div>
            </button>
          </div>
        </div>
      )}

      {/* Quick Agent Search Bar */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="section-title">
          <span>ស្វែងរក និងជ្រើសរើសភ្នាក់ងារ (Quick Agent Search & Auto-Fill)</span>
          <span className="badge badge-new">Auto-Fill</span>
        </div>
        <div style={{ position: "relative" }}>
          <input
            type="text"
            placeholder="វាយបញ្ចូល កូដភ្នាក់ងារ (PNPA...), ឈ្មោះខ្មែរ/ឡាតាំង, ឬលេខទូរស័ព្ទដើម្បីបំពេញដោយស្វ័យប្រវត្តិ..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearching(true);
            }}
            onFocus={() => setIsSearching(true)}
          />
          {isSearching && filteredAgents.length > 0 && (
            <div
              style={{
                position: "absolute",
                top: "100%",
                left: 0,
                right: 0,
                backgroundColor: "#fff",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                boxShadow: "0 8px 20px rgba(0,0,0,0.12)",
                zIndex: 50,
                maxHeight: 250,
                overflowY: "auto",
              }}
            >
              {filteredAgents.map((ag) => (
                <div
                  key={ag.id}
                  style={{
                    padding: "10px 16px",
                    borderBottom: "1px solid #f1f5f9",
                    cursor: "pointer",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                  onClick={() => handleSelectAgent(ag)}
                  onMouseEnter={(e) =>
                    (e.currentTarget.style.backgroundColor = "#f8fafc")
                  }
                  onMouseLeave={(e) =>
                    (e.currentTarget.style.backgroundColor = "#fff")
                  }
                >
                  <div>
                    <strong style={{ color: "var(--primary)" }}>{ag.agent_code}</strong> -{" "}
                    {ag.name_latin || ag.name_kh}
                    <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                      {ag.phone} | {ag.province} | {ag.bank_name} {ag.bank_account_no}
                    </div>
                  </div>
                  <button type="button" className="btn btn-secondary btn-sm">
                    ជ្រើសរើស
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
        {/* Left Column: Core Parameters & Party B */}
        <div>
          {/* Card: Case Parameters & Signer Hierarchy */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="section-title">
              <span>១. ព័ត៌មានបញ្ចប់ និងអ្នកចុះហត្ថលេខា (Signer & Dates)</span>
            </div>

            <div className="form-group">
              <label>សាខាប្រតិបត្តិការ (Branch):</label>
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

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="form-group">
                <label>កាលបរិច្ឆេទបញ្ចប់ (Termination Date):</label>
                <input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={terminationDate}
                  onChange={(e) => setTerminationDate(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>កាលបរិច្ឆេទទទួលកិច្ចសន្យាដើម (Original Contract Date):</label>
                <input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={contractDate}
                  onChange={(e) => setContractDate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label>អ្នកតំណាងភាគី A (Party A Signer for Docs 03, 04, 05):</label>
              <div style={{ display: "flex", gap: 20, marginTop: 4 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="signer_type"
                    value="BRANCH_DIRECTOR"
                    checked={signer === "BRANCH_DIRECTOR"}
                    onChange={() => setSigner("BRANCH_DIRECTOR")}
                  />
                  <span>Branch Director ({currentBranch.director_latin || currentBranch.director_kh})</span>
                </label>

                <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="radio"
                    name="signer_type"
                    value="VGD"
                    checked={signer === "VGD"}
                    onChange={() => setSigner("VGD")}
                  />
                  <span>Vice General Director (VGD)</span>
                </label>
              </div>
            </div>

            {signer === "VGD" && (
              <div
                style={{
                  background: "#f8fafc",
                  padding: 12,
                  borderRadius: 8,
                  border: "1px solid #e2e8f0",
                  marginBottom: 10,
                }}
              >
                <div className="form-group" style={{ marginBottom: 8 }}>
                  <label>ឈ្មោះ VGD (VGD Name):</label>
                  <input
                    type="text"
                    value={vgdName}
                    onChange={(e) => setVgdName(e.target.value)}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>តួនាទី VGD (VGD Title):</label>
                  <input
                    type="text"
                    value={vgdTitle}
                    onChange={(e) => setVgdTitle(e.target.value)}
                  />
                </div>
              </div>
            )}

            {/* Hierarchy Notice Alert */}
            <div
              style={{
                fontSize: "0.8rem",
                background: "#f1f5f9",
                borderLeft: "4px solid var(--primary)",
                padding: "8px 12px",
                borderRadius: 4,
                color: "#475569",
              }}
            >
              <strong>គោលការណ៍ចុះហត្ថលេខា:</strong> ឯកសារ <strong>02 Termination Agreement</strong> គឺត្រូវតែចុះហត្ថលេខាដោយ <strong>Branch Director</strong> ជានិច្ច ព្រោះជាអ្នកចុះកិច្ចសន្យាដើម។ ចំណែកឯកសារ <strong>03, 04, 05</strong> នឹងចុះហត្ថលេខាដោយ <strong>{signer === "VGD" ? "VGD" : "Branch Director"}</strong> តាមការជ្រើសរើសខាងលើ។
            </div>
          </div>

          {/* Card: Party B / Agent Info */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="section-title">
              <span>២. ព័ត៌មានភ្នាក់ងារ (Party B: Agent Details)</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12 }}>
              <div className="form-group">
                <label>កូដភ្នាក់ងារ (Agent Code):</label>
                <input
                  type="text"
                  value={agentCode}
                  onChange={(e) => setAgentCode(e.target.value)}
                  onBlur={() => setAgentCode(normalizeAgentCode(agentCode))}
                />
              </div>

              <div className="form-group">
                <label>ឈ្មោះភ្នាក់ងារ (Agent Name - Latin):</label>
                <div style={{ display: "flex", gap: 6 }}>
                  <select
                    style={{ width: 85 }}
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

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="form-group">
                <label>អត្តសញ្ញាណប័ណ្ណ (ID Card No.):</label>
                <input
                  type="text"
                  value={idNo}
                  onChange={(e) => setIdNo(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>ថ្ងៃចេញប័ណ្ណ (ID Issue Date):</label>
                <input
                  type="text"
                  placeholder="DD/MM/YYYY"
                  value={idDate}
                  onChange={(e) => setIdDate(e.target.value)}
                />
              </div>
            </div>

            <div className="form-group">
              <label>លេខទូរស័ព្ទ (Contact Phone):</label>
              <input
                type="text"
                placeholder="097..."
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onBlur={() => setPhone(normalizePhone(phone))}
              />
            </div>

            <div className="form-group">
              <label>អាសយដ្ឋានទីតាំងភ្នាក់ងារ (Registered Operational Address):</label>
              <input
                type="text"
                placeholder="Dangkao, Prey Sa, Mphey Buon"
                value={regAddress}
                onChange={(e) => setRegAddress(e.target.value)}
                onBlur={() => setRegAddress(normalizeAddress(regAddress, branchCode, currentBranch.province_kh))}
              />
            </div>

            <div className="form-group">
              <label>អាសយដ្ឋានផ្ទះផ្ទាល់ខ្លួន (Permanent Residence Address):</label>
              <input
                type="text"
                placeholder="Bavel, Bavel, Bavel (Battambang)"
                value={homeAddress}
                onChange={(e) => setHomeAddress(e.target.value)}
                onBlur={() => setHomeAddress(normalizeAddress(homeAddress, branchCode, currentBranch.province_kh))}
              />
            </div>

            <div className="section-title" style={{ marginTop: 16, fontSize: "0.95rem" }}>
              <span>គណនីធនាគារសម្រាប់បង្វិលប្រាក់ (Refund Bank Account)</span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
              <div className="form-group">
                <label>ឈ្មោះធនាគារ (Bank):</label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>ឈ្មោះម្ចាស់គណនី (Name):</label>
                <input
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>លេខគណនី (Account No.):</label>
                <input
                  type="text"
                  value={accountNo}
                  onChange={(e) => setAccountNo(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Equipment Inspection & Financial Reconciliation */}
        <div>
          {/* Card: Equipment Handover Inspection (Doc 03) */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="section-title">
              <span>៣. ការដកហូតសម្ភារៈ និងឧបករណ៍ (Doc 03: Tool Handover)</span>
              <span className="badge badge-old">Ded: ${calc.ded_tool.toFixed(2)}</span>
            </div>

            <table style={{ width: "100%", fontSize: "0.85rem" }}>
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
                    <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>តម្លៃដើម: $150.00</div>
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={printerIssued}
                      onChange={(e) => setPrinterIssued(e.target.checked)}
                    />
                  </td>
                  <td>
                    <select
                      value={printerCondition}
                      disabled={!printerIssued}
                      onChange={(e) => handlePrinterConditionChange(e.target.value as ToolCondition)}
                      style={{ fontSize: "0.8rem", padding: "4px 8px" }}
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
                      style={{ width: 80, textAlign: "right", fontSize: "0.85rem", padding: "4px 6px" }}
                    />
                  </td>
                </tr>

                {/* Scale */}
                <tr>
                  <td>
                    <strong>30 kg Mechanical Scale</strong>
                    <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>តម្លៃដើម: $65.00</div>
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={scaleIssued}
                      onChange={(e) => setScaleIssued(e.target.checked)}
                    />
                  </td>
                  <td>
                    <select
                      value={scaleCondition}
                      disabled={!scaleIssued}
                      onChange={(e) => handleScaleConditionChange(e.target.value as ToolCondition)}
                      style={{ fontSize: "0.8rem", padding: "4px 8px" }}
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
                      style={{ width: 80, textAlign: "right", fontSize: "0.85rem", padding: "4px 6px" }}
                    />
                  </td>
                </tr>

                {/* Basket */}
                <tr>
                  <td>
                    <strong>Delivery Plastic Basket</strong>
                    <div style={{ color: "var(--muted)", fontSize: "0.75rem" }}>តម្លៃដើម: $35.00</div>
                  </td>
                  <td style={{ textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={basketIssued}
                      onChange={(e) => setBasketIssued(e.target.checked)}
                    />
                  </td>
                  <td>
                    <select
                      value={basketCondition}
                      disabled={!basketIssued}
                      onChange={(e) => handleBasketConditionChange(e.target.value as ToolCondition)}
                      style={{ fontSize: "0.8rem", padding: "4px 8px" }}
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
                      style={{ width: 80, textAlign: "right", fontSize: "0.85rem", padding: "4px 6px" }}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Card: Internal Assessment Liabilities (Doc 04) */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="section-title">
              <span>៤. សវនកម្មបំណុលប្រតិបត្តិការ (Doc 04: Internal Audit)</span>
              <span className="badge badge-old">Liabilities: ${calc.ass_total.toFixed(2)}</span>
            </div>

            {/* 1. Tool / Equipment Deduction (Directly adjustable) */}
            <div className="form-group" style={{ marginBottom: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                <label style={{ margin: 0 }}>
                  <strong>១. កាត់កងឧបករណ៍ / សម្ភារៈ (1. Tool / Equipment Deduction $):</strong>
                </label>
                {customDedTool !== null && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ fontSize: "0.75rem", padding: "2px 8px", cursor: "pointer" }}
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
              <div style={{ fontSize: "0.75rem", color: "var(--muted)", marginTop: 4 }}>
                {customDedTool !== null
                  ? "អ្នកបានកែប្រែចំនួននេះដោយផ្ទាល់ (Custom deduction override)"
                  : `គណនាស្វ័យប្រវត្តិតាមតារាងឧបករណ៍ខាងលើ ($${toolsSum.toFixed(2)}) — អ្នកអាចចុចកែប្រែចំនួននេះដោយផ្ទាល់បាន`}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="form-group">
                <label>២. បំណុល AR / COD មិនទាន់ទូទាត់ (2. Unpaid AR $):</label>
                <input
                  type="number"
                  step="0.01"
                  value={assAr}
                  onChange={(e) => setAssAr(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>៣. ទំនិញបាត់បង់ (3. Inventory Shortage $):</label>
                <input
                  type="number"
                  step="0.01"
                  value={assInventory}
                  onChange={(e) => setAssInventory(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div className="form-group">
                <label>៤. ទំនិញខូចខាត (4. Damaged Goods $):</label>
                <input
                  type="number"
                  step="0.01"
                  value={assDamaged}
                  onChange={(e) => setAssDamaged(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label>៥. ពិន័យកិច្ចសន្យា (5. Contract Penalty $):</label>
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
                fontSize: "0.8rem",
                color: "var(--muted)",
                background: "#f8fafc",
                padding: "8px 12px",
                borderRadius: 4,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span>Audited Liabilities in Words: <em>{calc.ass_total_words}</em></span>
              <strong>Total: ${calc.ass_total.toFixed(2)}</strong>
            </div>
          </div>

          {/* Card: Financial Reconciliation & Net Refund (Doc 05) */}
          <div
            className="card"
            style={{
              marginBottom: 20,
              backgroundColor: "#fffbfa",
              borderColor: "var(--primary)",
            }}
          >
            <div className="section-title">
              <span>៥. ការទូទាត់ប្រាក់កក់ចុងក្រោយ (Doc 05: Final Settlement)</span>
            </div>

            <div className="form-group" style={{ marginBottom: 14 }}>
              <label>ប្រាក់កក់សុវត្ថិភាពសាច់ប្រាក់ដើម (Base Cash Deposit $):</label>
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
                padding: 14,
                fontSize: "0.9rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>A. INITIAL SECURITY DEPOSIT (Base + Equipment):</strong>
                <strong>${calc.initial_deposit.toFixed(2)}</strong>
              </div>
              <div style={{ paddingLeft: 12, color: "var(--muted)", fontSize: "0.8rem", marginBottom: 8 }}>
                Base Cash: ${calc.base_security_deposit.toFixed(2)} + Issued Tools: ${calc.issued_equip_total.toFixed(2)}
              </div>

              <div style={{ borderTop: "1px dashed #e2e8f0", paddingTop: 8, marginBottom: 4, display: "flex", justifyContent: "space-between" }}>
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

              <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid #cbd5e1", paddingTop: 8, fontWeight: 600 }}>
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

              <div style={{ marginTop: 8, fontSize: "0.8rem", color: "#64748b", fontStyle: "italic" }}>
                "{calc.net_words}"
              </div>
            </div>

            <div style={{ marginTop: 20 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{
                  width: "100%",
                  padding: "14px",
                  fontSize: "1.05rem",
                  fontWeight: 700,
                }}
                disabled={isGenerating}
                onClick={handleGenerate}
              >
                {isGenerating
                  ? "កំពុងបង្កើតឯកសារទាំង ៤..."
                  : "បង្កើតកិច្ចសន្យាបញ្ចប់ទាំង ៤ (Generate 4 Termination Documents)"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
