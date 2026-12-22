import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { getSessionUser, resolveUserBranch } from "@/lib/auth";
import { ContractRecord, classifyContractRecord } from "@/lib/shared";

export const dynamic = "force-dynamic";

function formatCreatedAt(raw?: string | null): string {
  if (!raw) return "—";
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Phnom_Penh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export default async function ContractDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSessionUser();
  if (!session) {
    return (
      <div style={{ maxWidth: 680, margin: "48px auto", padding: "0 16px" }}>
        <div className="card" style={{ padding: 28, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px" }}>សូមចូលប្រព័ន្ធជាមុនសិន (Sign in required)</h2>
          <p style={{ color: "var(--muted)", margin: "0 0 18px" }}>
            Please sign in on the main dashboard to view contract details.
          </p>
          <Link href="/" className="btn btn-primary">
            Go to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { id } = await params;
  const numericId = Number(id);
  const userBranch = await resolveUserBranch(session);

  if (!id || !Number.isInteger(numericId) || numericId <= 0) {
    return (
      <div style={{ maxWidth: 680, margin: "48px auto", padding: "0 16px" }}>
        <div className="card" style={{ padding: 28, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px" }}>Invalid Contract ID</h2>
          <Link href="/?tab=history" className="btn btn-secondary">
            ← Back to Contracts History
          </Link>
        </div>
      </div>
    );
  }

  const { data } = await supabase
    .from("contracts")
    .select("*")
    .eq("id", numericId)
    .maybeSingle();

  const record = data as ContractRecord | null;

  if (!record) {
    return (
      <div style={{ maxWidth: 680, margin: "48px auto", padding: "0 16px" }}>
        <div className="card" style={{ padding: 28, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px" }}>Contract Not Found (#{numericId})</h2>
          <p style={{ color: "var(--muted)", margin: "0 0 18px" }}>
            រកមិនឃើញកិច្ចសន្យានេះក្នុងប្រព័ន្ធទេ។
          </p>
          <Link href="/?tab=history" className="btn btn-secondary">
            ← Back to Contracts History
          </Link>
        </div>
      </div>
    );
  }

  if (
    userBranch &&
    (record.branch_code || "").toUpperCase() !== userBranch.toUpperCase()
  ) {
    return (
      <div style={{ maxWidth: 680, margin: "48px auto", padding: "0 16px" }}>
        <div className="card" style={{ padding: 28, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px" }}>Access Restricted</h2>
          <p style={{ color: "var(--muted)", margin: "0 0 18px" }}>
            You can only view contracts belonging to your branch ({userBranch}).
          </p>
          <Link href="/?tab=history" className="btn btn-secondary">
            ← Back to Contracts History
          </Link>
        </div>
      </div>
    );
  }

  const typeMeta = classifyContractRecord(record);
  const payload = record.payload || {};
  const isTermination = Boolean(payload.is_termination);
  const termPayload = payload.termination_payload || {};
  const termCalc = payload.termination_calc || null;
  const createdBy = payload.created_by_name || payload.created_by || "—";
  const createdByUser = payload.created_by ? `@${payload.created_by}` : "";

  // Collect downloadable files
  const files: { label: string; path: string }[] = [];
  const seenPaths = new Set<string>();
  if (Array.isArray(payload.files)) {
    for (const f of payload.files) {
      if (f && typeof f.path === "string" && f.path.trim() && !seenPaths.has(f.path.trim())) {
        seenPaths.add(f.path.trim());
        files.push({ label: f.label || f.path, path: f.path.trim() });
      }
    }
  }
  if (record.docx_path && !seenPaths.has(record.docx_path.trim())) {
    seenPaths.add(record.docx_path.trim());
    files.push({
      label: record.docx_path.toLowerCase().endsWith(".zip")
        ? "All Documents (.zip)"
        : "Document (.docx)",
      path: record.docx_path.trim(),
    });
  }
  if (record.pdf_path && !seenPaths.has(record.pdf_path.trim())) {
    seenPaths.add(record.pdf_path.trim());
    files.push({ label: "Document (.pdf)", path: record.pdf_path.trim() });
  }

  const regAddress =
    termPayload.reg_address || payload.address_full || "—";
  const homeAddress = termPayload.home_address || "";
  const bankName = termPayload.bank_name || payload.bank_name || "—";
  const accountName =
    termPayload.account_name || payload.bank_account_name || "—";
  const accountNo = termPayload.account_no || payload.bank_account_no || "—";

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", padding: "24px 16px 64px" }}>
      {/* Top Bar */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 18,
        }}
      >
        <Link href="/?tab=history" className="btn btn-secondary btn-sm">
          ← ត្រឡប់ទៅប្រវត្តិកិច្ចសន្យា (Back to History)
        </Link>
        <span style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
          Record #{record.id} · Created {formatCreatedAt(record.created_at)}
        </span>
      </div>

      {/* Header Summary Card */}
      <div
        className="card"
        style={{
          marginBottom: 18,
          borderLeft: `5px solid ${typeMeta.badgeColor}`,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 14,
          }}
        >
          <div>
            <span
              className="badge"
              style={{
                background: typeMeta.badgeBg,
                color: typeMeta.badgeColor,
                fontWeight: 700,
                fontSize: "0.78rem",
                marginBottom: 8,
                display: "inline-block",
              }}
            >
              {typeMeta.labelEn} — {typeMeta.labelKh}
            </span>
            <h1 style={{ margin: 0, fontSize: "1.45rem", color: "var(--text)" }}>
              {record.contract_no} · {record.agent_name_latin || record.agent_name_kh}
            </h1>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>Created By</div>
            <div style={{ fontWeight: 700, color: "var(--text)" }}>
              {createdBy}{" "}
              {createdByUser && createdBy !== payload.created_by && (
                <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: "0.82rem" }}>
                  ({createdByUser})
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="term-review-grid">
          <div className="term-review-item">
            <span className="term-review-label">Contract / Agent Code</span>
            <span className="term-review-value">{record.contract_no}</span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Branch (សាខា)</span>
            <span className="term-review-value">{record.branch_code}</span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Contract / Effective Date</span>
            <span className="term-review-value">{record.contract_date || "—"}</span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Template Format</span>
            <span className="term-review-value">{record.template_type}</span>
          </div>
        </div>
      </div>

      {/* Stored Files Download Card */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="section-title">
          <span>ឯកសារដែលបានរក្សាទុក (Stored Documents)</span>
          <span className="badge badge-new">{files.length} file(s)</span>
        </div>
        {files.length === 0 ? (
          <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.88rem" }}>
            No downloadable files recorded for this contract.
          </p>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
              gap: 10,
            }}
          >
            {files.map((f) => (
              <a
                key={f.path}
                href={`/api/contracts/${record.id}/download?file=${encodeURIComponent(f.path)}`}
                className="btn btn-secondary btn-sm"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  textAlign: "left",
                  padding: "10px 14px",
                  height: "auto",
                  gap: 2,
                  textDecoration: "none",
                }}
              >
                <span style={{ fontWeight: 600, color: "var(--primary)" }}>{f.label}</span>
                <span
                  style={{
                    fontSize: "0.74rem",
                    color: "var(--muted)",
                    wordBreak: "break-all",
                  }}
                >
                  {f.path}
                </span>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Party B / Agent Info Card */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="section-title">
          <span>ព័ត៌មានភ្នាក់ងារ (Party B: Agent Details)</span>
        </div>
        <div className="term-review-grid">
          <div className="term-review-item">
            <span className="term-review-label">Agent Name (Khmer)</span>
            <span className="term-review-value">{record.agent_name_kh || "—"}</span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Agent Name (Latin)</span>
            <span className="term-review-value">{record.agent_name_latin || "—"}</span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">ID Card Number</span>
            <span className="term-review-value">
              {record.agent_id_number || "—"}
              {termPayload.id_date ? ` (${termPayload.id_date})` : ""}
            </span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Phone Number</span>
            <span className="term-review-value">{record.agent_phone || "—"}</span>
          </div>
          <div className="term-review-item" style={{ gridColumn: "1 / -1" }}>
            <span className="term-review-label">Address</span>
            <span className="term-review-value">{regAddress}</span>
          </div>
          {homeAddress && homeAddress !== regAddress && (
            <div className="term-review-item" style={{ gridColumn: "1 / -1" }}>
              <span className="term-review-label">Permanent Residence Address</span>
              <span className="term-review-value">{homeAddress}</span>
            </div>
          )}
          <div className="term-review-item" style={{ gridColumn: "1 / -1" }}>
            <span className="term-review-label">Bank Account</span>
            <span className="term-review-value">
              {bankName} | {accountName} | {accountNo}
            </span>
          </div>
        </div>
      </div>

      {/* Equipment & Deposit Card */}
      <div className="card" style={{ marginBottom: isTermination ? 18 : 0 }}>
        <div className="section-title">
          <span>ឧបករណ៍ និងប្រាក់កក់ (Equipment &amp; Deposit)</span>
        </div>
        <div className="term-review-grid">
          <div className="term-review-item">
            <span className="term-review-label">Xprinter Thermal Printer ($150)</span>
            <span className="term-review-value">
              {record.eq_printer ? "✓ Issued" : "Not Issued"}
              {isTermination && record.eq_printer && termPayload.printer_condition
                ? ` · ${termPayload.printer_condition} (Ded: $${Number(termPayload.printer_deduction || 0).toFixed(2)})`
                : ""}
            </span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">30 kg Mechanical Scale ($65)</span>
            <span className="term-review-value">
              {record.eq_scale ? "✓ Issued" : "Not Issued"}
              {isTermination && record.eq_scale && termPayload.scale_condition
                ? ` · ${termPayload.scale_condition} (Ded: $${Number(termPayload.scale_deduction || 0).toFixed(2)})`
                : ""}
            </span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Delivery Plastic Basket ($35)</span>
            <span className="term-review-value">
              {record.eq_basket ? "✓ Issued" : "Not Issued"}
              {isTermination && record.eq_basket && termPayload.basket_condition
                ? ` · ${termPayload.basket_condition} (Ded: $${Number(termPayload.basket_deduction || 0).toFixed(2)})`
                : ""}
            </span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Base / Fixed Cash Deposit</span>
            <span className="term-review-value">${Number(record.fixed_deposit || 0).toFixed(2)}</span>
          </div>
          <div className="term-review-item">
            <span className="term-review-label">Issued Equipment Deposit Total</span>
            <span className="term-review-value">${Number(record.eq_deposit_total || 0).toFixed(2)}</span>
          </div>
        </div>
      </div>

      {/* Termination & Financial Settlement Card (only for termination / withdraw records) */}
      {isTermination && (
        <div
          className="card"
          style={{
            backgroundColor: "#fffbfa",
            borderColor: "var(--primary-border)",
          }}
        >
          <div className="section-title">
            <span>ព័ត៌មានបញ្ចប់កិច្ចសន្យា និងការទូទាត់ប្រាក់កក់ (Termination &amp; Settlement)</span>
          </div>
          <div className="term-review-grid" style={{ marginBottom: termCalc ? 14 : 0 }}>
            <div className="term-review-item">
              <span className="term-review-label">Reason</span>
              <span className="term-review-value">{termPayload.termination_reason || "—"}</span>
            </div>
            <div className="term-review-item">
              <span className="term-review-label">Original Contract Date</span>
              <span className="term-review-value">{termPayload.contract_date || "—"}</span>
            </div>
            {termPayload.handover_date && (
              <div className="term-review-item">
                <span className="term-review-label">Handover Date</span>
                <span className="term-review-value">{termPayload.handover_date}</span>
              </div>
            )}
            {termPayload.staff_name && (
              <div className="term-review-item">
                <span className="term-review-label">Staff Withdrawing Equipment</span>
                <span className="term-review-value">
                  {termPayload.staff_name}
                  {termPayload.staff_position ? ` (${termPayload.staff_position})` : ""}
                </span>
              </div>
            )}
          </div>

          {termCalc && (
            <div
              style={{
                background: "#ffffff",
                border: "1px solid #e2e8f0",
                borderRadius: 8,
                padding: 14,
                fontSize: "0.9rem",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <strong>A. INITIAL SECURITY DEPOSIT PAID</strong>
                <strong>${Number(termCalc.initial_deposit || 0).toFixed(2)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>1. Equipment / Tool Deduction</span>
                <span>-${Number(termCalc.ded_tool || 0).toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>2. Outstanding AR / Unpaid Invoices</span>
                <span>-${Number(termCalc.ded_ar || 0).toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                <span>3. Goods Shortage, Damage &amp; Penalty</span>
                <span>-${Number(termCalc.ded_goods || 0).toFixed(2)}</span>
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
                <span>B. TOTAL DEDUCTIONS</span>
                <span>${Number(termCalc.ded_total || 0).toFixed(2)}</span>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginTop: 10,
                  padding: "10px 12px",
                  borderRadius: 6,
                  background: Number(termCalc.net_refund || 0) >= 0 ? "#f0fdf4" : "#fef2f2",
                  color: Number(termCalc.net_refund || 0) >= 0 ? "#166534" : "#991b1b",
                  fontWeight: 700,
                  fontSize: "1.02rem",
                }}
              >
                <span>C. NET FINAL REFUNDABLE AMOUNT (A - B)</span>
                <span>${Number(termCalc.net_refund || 0).toFixed(2)}</span>
              </div>
              {termCalc.net_words && (
                <div style={{ marginTop: 6, fontSize: "0.82rem", color: "#64748b", fontStyle: "italic" }}>
                  &ldquo;{termCalc.net_words}&rdquo;
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
