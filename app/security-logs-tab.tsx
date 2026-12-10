"use client";

import React, { useCallback, useEffect, useState } from "react";

interface SecurityLogItem {
  id: number;
  event_type: "login_success" | "login_failed" | "login_blocked" | "logout";
  username: string;
  display_name: string;
  role: string;
  branch_code: string;
  ip_address: string;
  country: string;
  region: string;
  city: string;
  latitude: string;
  longitude: string;
  timezone: string;
  device_type: string;
  os: string;
  browser: string;
  user_agent: string;
  reason: string;
  is_new_ip: boolean;
  created_at: string;
}

interface SecurityLogsResponse {
  logs: SecurityLogItem[];
  total: number;
  limit: number;
  offset: number;
  summary: {
    total24h: number;
    success24h: number;
    failed24h: number;
    blocked24h: number;
    uniqueIps24h: number;
  };
  rateLimit: {
    backend: "upstash-redis" | "memory-fallback";
    windowMinutes: number;
    maxFailsPerUserIp: number;
    maxFailsPerIp: number;
  };
  alerts: {
    telegram: boolean;
    email: boolean;
    events: string[];
  };
}

interface SecurityLogsTabProps {
  onToast?: (msg: string, isError?: boolean) => void;
}

const PAGE_SIZE = 30;

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-GB", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    return iso;
  }
}

function formatLocationText(item: SecurityLogItem): string {
  const parts = [item.city, item.region, item.country].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  if (
    item.ip_address === "127.0.0.1" ||
    item.ip_address === "::1" ||
    item.ip_address === "localhost"
  ) {
    return "Localhost";
  }
  return "Unknown";
}

function eventBadgeStyle(eventType: SecurityLogItem["event_type"]): {
  label: string;
  bg: string;
  color: string;
  border: string;
} {
  switch (eventType) {
    case "login_success":
      return {
        label: "Login Success",
        bg: "#dcfce7",
        color: "#166534",
        border: "#bbf7d0",
      };
    case "login_failed":
      return {
        label: "Login Failed",
        bg: "#fef3c7",
        color: "#92400e",
        border: "#fde68a",
      };
    case "login_blocked":
      return {
        label: "Blocked (429)",
        bg: "#fee2e2",
        color: "#991b1b",
        border: "#fecaca",
      };
    case "logout":
      return {
        label: "Logout",
        bg: "#f1f5f9",
        color: "#475569",
        border: "#e2e8f0",
      };
  }
}

export default function SecurityLogsTab({ onToast }: SecurityLogsTabProps) {
  const [data, setData] = useState<SecurityLogsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>("");
  const [eventType, setEventType] = useState<string>("all");
  const [searchInput, setSearchInput] = useState<string>("");
  const [appliedSearch, setAppliedSearch] = useState<string>("");
  const [offset, setOffset] = useState<number>(0);
  const [testingAlert, setTestingAlert] = useState<boolean>(false);
  const [unlockingId, setUnlockingId] = useState<number | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({
        event_type: eventType,
        limit: String(PAGE_SIZE),
        offset: String(offset),
      });
      if (appliedSearch.trim()) {
        params.set("q", appliedSearch.trim());
      }
      const res = await fetch(`/api/security/logs?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.detail || "Failed to load security logs");
        return;
      }
      setData(json as SecurityLogsResponse);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [eventType, appliedSearch, offset]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOffset(0);
    setAppliedSearch(searchInput);
  };

  const handleTestAlert = async () => {
    setTestingAlert(true);
    try {
      const res = await fetch("/api/security/logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test_alert" }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast?.(json.detail || "Alert test failed", true);
        return;
      }
      const channels = [
        json.telegramSent ? "Telegram" : null,
        json.emailSent ? "Email" : null,
      ].filter(Boolean);
      if (channels.length > 0) {
        onToast?.(`Test alert sent via ${channels.join(" & ")}!`);
      } else {
        onToast?.(
          json.errors?.join("; ") || "Alert could not be delivered",
          true
        );
      }
    } catch (err: unknown) {
      onToast?.(err instanceof Error ? err.message : "Alert test failed", true);
    } finally {
      setTestingAlert(false);
    }
  };

  const handleUnlockIp = async (item: SecurityLogItem) => {
    setUnlockingId(item.id);
    try {
      const res = await fetch("/api/security/logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "unlock_ip",
          ip: item.ip_address,
          username: item.username,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        onToast?.(json.detail || "Failed to unlock IP", true);
        return;
      }
      onToast?.(`Rate limit cleared for IP ${item.ip_address}`);
    } catch (err: unknown) {
      onToast?.(err instanceof Error ? err.message : "Unlock failed", true);
    } finally {
      setUnlockingId(null);
    }
  };

  const summary = data?.summary;
  const total = data?.total ?? 0;
  const startIdx = total === 0 ? 0 : offset + 1;
  const endIdx = Math.min(total, offset + PAGE_SIZE);

  return (
    <div className="card">
      <div
        className="section-title"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <span>កំណត់ត្រាសុវត្ថិភាព និង ការចូលប្រព័ន្ធ (Admin Security Logs)</span>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleTestAlert}
            disabled={testingAlert}
          >
            {testingAlert ? "កំពុងផ្ញើ..." : "សាកល្បងការជូនដំណឹង (Test Alert)"}
          </button>
          <button
            type="button"
            className="btn btn-preview btn-sm"
            onClick={loadLogs}
            disabled={loading}
          >
            {loading ? "កំពុងផ្ទុក..." : "ផ្ទុកឡើងវិញ (Refresh)"}
          </button>
        </div>
      </div>

      {/* 24h Summary Cards */}
      <div
        className="grid-4"
        style={{ marginBottom: 16, gap: 12 }}
      >
        <div
          style={{
            background: "#f0fdf4",
            border: "1px solid #bbf7d0",
            borderRadius: 10,
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.78rem", color: "#166534", fontWeight: 600 }}>
            ចូលជោគជ័យ (24h Success)
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#14532d", marginTop: 4 }}>
            {summary?.success24h ?? "—"}
          </div>
        </div>
        <div
          style={{
            background: "#fffbeb",
            border: "1px solid #fde68a",
            borderRadius: 10,
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.78rem", color: "#92400e", fontWeight: 600 }}>
            ចូលបរាជ័យ (24h Failed)
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#78350f", marginTop: 4 }}>
            {summary?.failed24h ?? "—"}
          </div>
        </div>
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fecaca",
            borderRadius: 10,
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.78rem", color: "#991b1b", fontWeight: 600 }}>
            ត្រូវបានរារាំង (24h Blocked)
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#7f1d1d", marginTop: 4 }}>
            {summary?.blocked24h ?? "—"}
          </div>
        </div>
        <div
          style={{
            background: "#f8fafc",
            border: "1px solid var(--border)",
            borderRadius: 10,
            padding: "12px 14px",
          }}
        >
          <div style={{ fontSize: "0.78rem", color: "#475569", fontWeight: 600 }}>
            អាសយដ្ឋាន IP ផ្សេងគ្នា (24h Unique IPs)
          </div>
          <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "#0f172a", marginTop: 4 }}>
            {summary?.uniqueIps24h ?? "—"}
          </div>
        </div>
      </div>

      {/* Protection & Alert Status Strip */}
      {data && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            background: "#f8fafc",
            border: "1px solid var(--border)",
            borderRadius: 10,
            padding: "10px 14px",
            marginBottom: 16,
            fontSize: "0.82rem",
            color: "#334155",
          }}
        >
          <span>
            <strong>Rate Limit:</strong>{" "}
            <span
              style={{
                color:
                  data.rateLimit.backend === "upstash-redis"
                    ? "#166534"
                    : "#92400e",
                fontWeight: 600,
              }}
            >
              {data.rateLimit.backend === "upstash-redis"
                ? "Upstash Redis"
                : "Memory Fallback"}
            </span>{" "}
            ({data.rateLimit.maxFailsPerUserIp} fails / {data.rateLimit.windowMinutes}m)
          </span>
          <span style={{ color: "#cbd5e1" }}>|</span>
          <span>
            <strong>Telegram Alerts:</strong>{" "}
            <span
              style={{
                color: data.alerts.telegram ? "#166534" : "#64748b",
                fontWeight: 600,
              }}
            >
              {data.alerts.telegram ? "Active" : "Not configured"}
            </span>
          </span>
          <span style={{ color: "#cbd5e1" }}>|</span>
          <span>
            <strong>Email Alerts:</strong>{" "}
            <span
              style={{
                color: data.alerts.email ? "#166534" : "#64748b",
                fontWeight: 600,
              }}
            >
              {data.alerts.email ? "Active" : "Not configured"}
            </span>
          </span>
        </div>
      )}

      {/* Filters */}
      <form
        onSubmit={handleSearchSubmit}
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 16,
          alignItems: "center",
        }}
      >
        <select
          value={eventType}
          onChange={(e) => {
            setEventType(e.target.value);
            setOffset(0);
          }}
          style={{ width: 200 }}
        >
          <option value="all">ព្រឹត្តិការណ៍ទាំងអស់ (All Events)</option>
          <option value="login_success">Login Success</option>
          <option value="login_failed">Login Failed</option>
          <option value="login_blocked">Blocked (Rate Limit)</option>
          <option value="logout">Logout</option>
        </select>

        <input
          type="text"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="ស្វែងរកតាម Username, IP, ទីក្រុង, ប្រទេស, ឧបករណ៍..."
          style={{ flex: "1 1 260px" }}
        />

        <button type="submit" className="btn btn-preview btn-sm">
          ស្វែងរក (Search)
        </button>

        {(appliedSearch || eventType !== "all") && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setSearchInput("");
              setAppliedSearch("");
              setEventType("all");
              setOffset(0);
            }}
          >
            សម្អាត (Clear)
          </button>
        )}
      </form>

      {error && (
        <div
          style={{
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            padding: "10px 14px",
            borderRadius: 8,
            marginBottom: 14,
            fontSize: "0.88rem",
          }}
        >
          {error}
        </div>
      )}

      {/* Logs Table */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>ពេលវេលា (Time)</th>
              <th>ស្ថានភាព (Event)</th>
              <th>គណនី (Account)</th>
              <th>IP Address</th>
              <th>ទីតាំង (Location)</th>
              <th>ឧបករណ៍ (Device / OS / Browser)</th>
              <th>ព័ត៌មានលម្អិត (Details)</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  កំពុងផ្ទុកទិន្នន័យសុវត្ថិភាព...
                </td>
              </tr>
            ) : !data || data.logs.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: 24, color: "#64748b" }}>
                  មិនទាន់មានកំណត់ត្រាសុវត្ថិភាពនៅឡើយទេ។ (No security logs found)
                </td>
              </tr>
            ) : (
              data.logs.map((item) => {
                const badge = eventBadgeStyle(item.event_type);
                const loc = formatLocationText(item);
                const hasCoords = Boolean(item.latitude && item.longitude);
                return (
                  <tr key={item.id}>
                    <td style={{ whiteSpace: "nowrap", fontSize: "0.82rem" }}>
                      {formatDateTime(item.created_at)}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <span
                        style={{
                          display: "inline-block",
                          padding: "3px 8px",
                          borderRadius: 999,
                          fontSize: "0.75rem",
                          fontWeight: 600,
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {badge.label}
                      </span>
                      {item.is_new_ip && (
                        <span
                          style={{
                            display: "inline-block",
                            marginLeft: 6,
                            padding: "2px 6px",
                            borderRadius: 999,
                            fontSize: "0.7rem",
                            fontWeight: 700,
                            background: "#fef9c3",
                            color: "#854d0e",
                            border: "1px solid #fde047",
                          }}
                          title="First time this account logged in from this IP"
                        >
                          NEW IP
                        </span>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.username || "—"}</div>
                      {(item.role || item.branch_code) && (
                        <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                          {[item.role, item.branch_code].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <code>{item.ip_address || "unknown"}</code>
                      {item.event_type === "login_blocked" &&
                        item.ip_address &&
                        item.ip_address !== "unknown" && (
                          <div style={{ marginTop: 4 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ padding: "2px 6px", fontSize: "0.72rem" }}
                              disabled={unlockingId === item.id}
                              onClick={() => handleUnlockIp(item)}
                            >
                              {unlockingId === item.id ? "..." : "Unlock IP"}
                            </button>
                          </div>
                        )}
                    </td>
                    <td>
                      <div>
                        {hasCoords ? (
                          <a
                            href={`https://www.google.com/maps?q=${encodeURIComponent(
                              `${item.latitude},${item.longitude}`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: "#1d4ed8", textDecoration: "underline" }}
                            title={`Coordinates: ${item.latitude}, ${item.longitude}`}
                          >
                            {loc}
                          </a>
                        ) : (
                          loc
                        )}
                      </div>
                      {item.timezone && (
                        <div style={{ fontSize: "0.73rem", color: "#64748b" }}>
                          {item.timezone}
                        </div>
                      )}
                    </td>
                    <td title={item.user_agent || ""}>
                      <div style={{ fontWeight: 500, fontSize: "0.84rem" }}>
                        {item.device_type || "Unknown"} · {item.os || "Unknown"}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                        {item.browser || "Unknown"}
                      </div>
                    </td>
                    <td style={{ fontSize: "0.8rem", color: "#475569", maxWidth: 220 }}>
                      {item.reason || "—"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: 14,
          fontSize: "0.82rem",
          color: "#475569",
        }}
      >
        <span>
          បង្ហាញ {startIdx}–{endIdx} នៃ {total} កំណត់ត្រា
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={offset === 0 || loading}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            ← មុន (Prev)
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={offset + PAGE_SIZE >= total || loading}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            បន្ទាប់ (Next) →
          </button>
        </div>
      </div>
    </div>
  );
}
