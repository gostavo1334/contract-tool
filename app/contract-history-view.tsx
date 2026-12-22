"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ContractRecord,
  ContractTypeFilter,
  CONTRACT_TYPE_OPTIONS,
  classifyContractRecord,
} from "@/lib/shared";

interface Props {
  contracts: ContractRecord[];
  currentUser: {
    username: string;
    displayName: string;
    role: string;
    branchCode?: string | null;
  };
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export default function ContractHistoryView({
  contracts,
  currentUser,
  onRefresh,
  isRefreshing = false,
}: Props) {
  const [selectedType, setSelectedType] = useState<ContractTypeFilter>("all");
  const [userFilter, setUserFilter] = useState<string>("all"); // "all" | "mine" | "<username>"
  const [searchQuery, setSearchQuery] = useState<string>("");

  const currentUsernameLower = (currentUser.username || "").trim().toLowerCase();

  // Distinct creators present in the loaded history (for admin / branch filter dropdown)
  const creatorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of contracts) {
      const uname = (c.payload?.created_by || "").trim();
      if (!uname) continue;
      const key = uname.toLowerCase();
      if (!map.has(key)) {
        map.set(key, c.payload?.created_by_name || uname);
      }
    }
    return Array.from(map.entries()).map(([username, displayName]) => ({
      username,
      displayName,
    }));
  }, [contracts]);

  // Apply user filter + search first so type counts reflect the active user scope
  const userScopedContracts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contracts.filter((c) => {
      const creator = (c.payload?.created_by || "").trim().toLowerCase();
      if (userFilter === "mine") {
        if (!creator || creator !== currentUsernameLower) return false;
      } else if (userFilter !== "all") {
        if (creator !== userFilter) return false;
      }

      if (q) {
        const hay = [
          c.contract_no,
          c.branch_code,
          c.agent_name_kh,
          c.agent_name_latin,
          c.agent_phone,
          c.payload?.created_by || "",
          c.payload?.created_by_name || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [contracts, userFilter, currentUsernameLower, searchQuery]);

  // Counts per contract type
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: userScopedContracts.length };
    for (const opt of CONTRACT_TYPE_OPTIONS) {
      if (opt.key !== "all") counts[opt.key] = 0;
    }
    for (const c of userScopedContracts) {
      const meta = classifyContractRecord(c);
      const bucket = meta.key === "doc05" ? "doc03" : meta.key;
      counts[bucket] = (counts[bucket] || 0) + 1;
    }
    return counts;
  }, [userScopedContracts]);

  // Final filtered rows
  const filteredContracts = useMemo(() => {
    if (selectedType === "all") return userScopedContracts;
    return userScopedContracts.filter((c) => {
      const meta = classifyContractRecord(c);
      if (selectedType === "doc03") {
        return meta.key === "doc03" || meta.key === "doc05";
      }
      return meta.key === selectedType;
    });
  }, [userScopedContracts, selectedType]);

  return (
    <div className="card">
      {/* Header */}
      <div
        className="section-title"
        style={{ flexWrap: "wrap", gap: 10, marginBottom: 14 }}
      >
        <span>
          ប្រវត្តិកិច្ចសន្យាដែលបានបង្កើត (Contracts History)
          {currentUser.branchCode ? ` — សាខា ${currentUser.branchCode}` : ""}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="badge badge-new">
            {filteredContracts.length} / {contracts.length}
          </span>
          {onRefresh && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onRefresh}
              disabled={isRefreshing}
            >
              {isRefreshing ? "Loading..." : "Refresh"}
            </button>
          )}
        </div>
      </div>

      {/* Contract Type Selection List (Pills) */}
      <div style={{ marginBottom: 14 }}>
        <div
          style={{
            fontSize: "0.78rem",
            fontWeight: 700,
            color: "var(--muted)",
            textTransform: "uppercase",
            letterSpacing: "0.03em",
            marginBottom: 8,
          }}
        >
          ជ្រើសរើសប្រភេទកិច្ចសន្យា (Select Contract Type)
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {CONTRACT_TYPE_OPTIONS.map((opt) => {
            const active = selectedType === opt.key;
            const count = typeCounts[opt.key] || 0;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSelectedType(opt.key)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "7px 12px",
                  borderRadius: 999,
                  border: active
                    ? `1.5px solid ${opt.badgeColor}`
                    : "1px solid #cbd5e1",
                  background: active ? opt.badgeBg : "#ffffff",
                  color: active ? opt.badgeColor : "#334155",
                  fontWeight: active ? 700 : 500,
                  fontSize: "0.82rem",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
              >
                <span>{opt.labelEn}</span>
                <span
                  style={{
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    padding: "1px 6px",
                    borderRadius: 999,
                    background: active ? "rgba(255,255,255,0.8)" : "#f1f5f9",
                    color: active ? opt.badgeColor : "#475569",
                  }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter Bar: Contract Type Dropdown + User History Scope + Search */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: 10,
          marginBottom: 16,
          padding: "12px 14px",
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
        }}
      >
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label style={{ fontSize: "0.78rem" }}>Contract Type (ប្រភេទកិច្ចសន្យា)</label>
          <select
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value as ContractTypeFilter)}
            style={{ fontSize: "0.86rem", padding: "7px 10px" }}
          >
            {CONTRACT_TYPE_OPTIONS.filter((o) => o.group !== "withdraw").map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.labelEn} ({typeCounts[opt.key] || 0})
              </option>
            ))}
            <optgroup label="Withdraw Contract Types (កិច្ចសន្យាដកហូតសម្ភារៈ / បិទភ្នាក់ងារ)">
              {CONTRACT_TYPE_OPTIONS.filter((o) => o.group === "withdraw").map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.labelEn} ({typeCounts[opt.key] || 0})
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label style={{ fontSize: "0.78rem" }}>User History (ប្រវត្តិតាមអ្នកប្រើប្រាស់)</label>
          <select
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            style={{ fontSize: "0.86rem", padding: "7px 10px" }}
          >
            <option value="all">
              All Users ({contracts.length})
            </option>
            <option value="mine">
              My Contracts Only (@{currentUser.username})
            </option>
            {creatorOptions
              .filter((u) => u.username !== currentUsernameLower)
              .map((u) => (
                <option key={u.username} value={u.username}>
                  {u.displayName} (@{u.username})
                </option>
              ))}
          </select>
        </div>

        <div className="form-group" style={{ marginBottom: 0 }}>
          <label style={{ fontSize: "0.78rem" }}>Search (ស្វែងរកកូដ ឬឈ្មោះ)</label>
          <input
            type="text"
            placeholder="Contract no, agent name, phone, user..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ fontSize: "0.86rem", padding: "7px 10px" }}
          />
        </div>
      </div>

      {/* Contracts Table */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>លេខកិច្ចសន្យា</th>
              <th>ប្រភេទកិច្ចសន្យា (Type)</th>
              <th>កាលបរិច្ឆេទ</th>
              <th>សាខា</th>
              <th>ភ្នាក់ងារ (ភាគី ខ)</th>
              <th>អ្នកបង្កើត (User)</th>
              <th>ប្រាក់កក់ / Net Refund</th>
              <th style={{ textAlign: "right" }}>ទំព័រលម្អិត (Page)</th>
            </tr>
          </thead>
          <tbody>
            {filteredContracts.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: "center", color: "var(--muted)", padding: 24 }}>
                  មិនមានប្រវត្តិកិច្ចសន្យាដែលត្រូវនឹងការជ្រើសរើសនេះទេ (No contracts match this filter)
                </td>
              </tr>
            ) : (
              filteredContracts.map((c) => {
                const typeMeta = classifyContractRecord(c);
                const creatorLabel =
                  c.payload?.created_by_name || c.payload?.created_by || "—";
                const netRefund = c.payload?.termination_calc?.net_refund;
                const isTerm = Boolean(c.payload?.is_termination);

                return (
                  <tr key={c.id}>
                    <td>
                      <Link
                        href={`/contracts/${c.id}`}
                        style={{
                          fontWeight: 700,
                          color: "var(--primary)",
                          textDecoration: "none",
                        }}
                      >
                        {c.contract_no}
                      </Link>
                    </td>
                    <td>
                      <span
                        className="badge"
                        style={{
                          background: typeMeta.badgeBg,
                          color: typeMeta.badgeColor,
                          fontWeight: 600,
                          fontSize: "0.75rem",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {typeMeta.labelEn}
                      </span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{c.contract_date}</td>
                    <td>{c.branch_code}</td>
                    <td>
                      <div style={{ fontWeight: 500 }}>
                        {c.agent_name_kh || c.agent_name_latin}
                      </div>
                      {c.agent_name_latin && c.agent_name_latin !== c.agent_name_kh && (
                        <div style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                          {c.agent_name_latin}
                        </div>
                      )}
                    </td>
                    <td>
                      <span style={{ fontSize: "0.84rem", color: "#334155", fontWeight: 500 }}>
                        {creatorLabel}
                      </span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {isTerm && typeof netRefund === "number" ? (
                        <span style={{ fontWeight: 600, color: netRefund >= 0 ? "#166534" : "#991b1b" }}>
                          Net: ${netRefund.toFixed(2)}
                        </span>
                      ) : (
                        <span>${Number(c.eq_deposit_total || 0).toFixed(2)}</span>
                      )}
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Link
                        href={`/contracts/${c.id}`}
                        className="btn btn-secondary btn-sm"
                        style={{ textDecoration: "none", fontSize: "0.78rem" }}
                      >
                        Open Page →
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
