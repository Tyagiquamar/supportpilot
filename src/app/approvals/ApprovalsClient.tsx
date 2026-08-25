"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { SuggestedAction } from "@/lib/domain";
import { can, type Role } from "@/lib/rbac";

export interface PendingActionRow extends SuggestedAction {
  ticketRef: string;
  ticketSubject: string;
}

export function ApprovalsClient({ rows, role }: { rows: PendingActionRow[]; role: Role }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, decision: "approve" | "reject"): Promise<void> {
    setBusy(id);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${id}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      router.refresh();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="card">
      {error ? (
        <div className="banner" style={{ marginTop: 0 }}>
          {error}
        </div>
      ) : null}
      <table className="data">
        <thead>
          <tr>
            <th>Ticket</th>
            <th>Tool</th>
            <th>Effect</th>
            <th>Status</th>
            <th>Decided by</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <b className="mono">{r.ticketRef}</b>
                <div className="dim" style={{ fontSize: 12 }}>
                  {r.ticketSubject}
                </div>
              </td>
              <td className="mono">{r.tool}</td>
              <td style={{ maxWidth: 380 }}>
                {r.effectSummary}
                <div className="param-row">
                  {Object.entries(r.params).map(([k, v]) => (
                    <span key={k} style={{ marginRight: 10 }}>
                      {k}={String(v)}
                    </span>
                  ))}
                </div>
              </td>
              <td>
                <span
                  className={`chip ${
                    r.status === "proposed"
                      ? "warn"
                      : r.status === "rejected"
                        ? "bad"
                        : r.status.startsWith("executed")
                          ? "good"
                          : "accent"
                  }`}
                >
                  {r.status}
                </span>
              </td>
              <td>{r.decidedByName ?? "-"}</td>
              <td>
                {r.status === "proposed" && can(role, "action.reject") ? (
                  <button
                    className="btn reject sm"
                    disabled={busy !== null}
                    onClick={() => void decide(r.id, "reject")}
                  >
                    Reject
                  </button>
                ) : null}{" "}
                {r.status === "proposed" && can(role, "action.approve") ? (
                  <button
                    className="btn approve sm"
                    disabled={busy !== null}
                    onClick={() => void decide(r.id, "approve")}
                  >
                    Approve
                  </button>
                ) : null}
                {r.status === "approved" && can(role, "action.execute") ? (
                  <span className="dim" style={{ fontSize: 12 }}>
                    execute via ticket view (confirm-gated)
                  </span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 ? <div className="empty">No suggested actions yet.</div> : null}
    </div>
  );
}
