"use client";

import { useState } from "react";
import type { SuggestedAction } from "@/lib/domain";
import { can, type Role } from "@/lib/rbac";

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  proposed: { label: "AWAITING APPROVAL", cls: "warn" },
  approved: { label: "APPROVED", cls: "good" },
  rejected: { label: "REJECTED", cls: "bad" },
  executed_simulated: { label: "EXECUTED (SIMULATED)", cls: "good" },
  executed: { label: "EXECUTED", cls: "good" },
  blocked_by_guard: { label: "BLOCKED BY GUARD", cls: "bad" },
};

export function ActionCard({
  action,
  role,
  onChanged,
}: {
  action: SuggestedAction;
  role: Role;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = STATUS_LABELS[action.status] ?? { label: action.status.toUpperCase(), cls: "" };

  async function decide(decision: "approve" | "reject"): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${action.id}/decide`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      onChanged();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  async function execute(): Promise<void> {
    const ok = window.confirm(
      "Execute this approved action?\n\nDemo build: nothing financial happens - the system only records the human-approved decision as 'executed_simulated'.",
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/actions/${action.id}/execute`, { method: "POST" });
      const body = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      onChanged();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  const preview = action.params as Record<string, unknown>;

  return (
    <div className="action-card gate">
      <div className="action-top">
        <span className="tool-name">{action.tool}</span>
        <span className={`chip warn`}>WRITE · approval required</span>
        <span className={`chip ${status.cls}`} style={{ marginLeft: "auto" }}>
          {status.label}
        </span>
      </div>
      <div className="effect">{action.effectSummary}</div>
      <div className="param-row">
        {Object.entries(preview).map(([k, v]) => (
          <span key={k} style={{ marginRight: 12 }}>
            {k}=<b style={{ color: "var(--muted)" }}>{String(v)}</b>
          </span>
        ))}
      </div>
      <div className="row mt8">
        {action.status === "proposed" && can(role, "action.reject") ? (
          <button className="btn reject sm" disabled={busy} onClick={() => void decide("reject")}>
            Reject
          </button>
        ) : null}
        {action.status === "proposed" && can(role, "action.approve") ? (
          <button className="btn approve sm" disabled={busy} onClick={() => void decide("approve")}>
            Approve
          </button>
        ) : null}
        {action.status === "approved" && can(role, "action.execute") ? (
          <button className="btn primary sm" disabled={busy} onClick={() => void execute()}>
            Execute (simulated)
          </button>
        ) : null}
        {action.status === "approved" && !can(role, "action.execute") ? (
          <span className="dim" style={{ fontSize: 12 }}>
            Approved - waiting for an admin to execute.
          </span>
        ) : null}
        {action.status === "proposed" && !can(role, "action.approve") && !can(role, "action.reject") ? (
          <span className="dim" style={{ fontSize: 12 }}>
            Your role cannot approve or reject actions.
          </span>
        ) : null}
        {busy ? <span className="dim">working…</span> : null}
      </div>
      {action.decidedAt && action.decidedByName ? (
        <div className="decided">
          Decision by <b>{action.decidedByName}</b> at{" "}
          <span className="mono">{new Date(action.decidedAt).toLocaleString("en-US", { timeZone: "UTC", hour12: false })} UTC</span>
        </div>
      ) : null}
      {action.status.startsWith("executed") && action.executedResult ? (
        <div className="decided">
          <span className="chip accent">no funds moved</span>{" "}
          {(action.executedResult as Record<string, unknown>).note as string}
        </div>
      ) : null}
      {error ? <div className="decided"><b className="bad" style={{ color: "var(--bad)" }}>Error:</b> {error}</div> : null}
    </div>
  );
}
