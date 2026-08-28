"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  Customer,
  Order,
  RunResult,
  Ticket,
  User,
} from "@/lib/domain";
import { can, ROLE_CAPABILITIES, type Role } from "@/lib/rbac";
import { ActionCard } from "./action-card";
import { Trace } from "./trace";

interface Props {
  ticket: Ticket;
  customer: Customer | null;
  orders: Order[];
  initialRun: RunResult | null;
  viewer: User;
}

const FEEDBACK_REASONS = [
  "wrong_tone",
  "wrong_policy",
  "missing_context",
  "hallucination",
  "wrong_action",
  "great_draft",
];

export function Workspace({ ticket, customer, orders, initialRun, viewer }: Props) {
  const router = useRouter();
  const role = viewer.role as Role;
  const [run, setRun] = useState<RunResult | null>(initialRun);
  const [draft, setDraft] = useState<string>(initialRun?.draftResponse ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [closeTicket, setCloseTicket] = useState(false);
  const [rating, setRating] = useState<"up" | "down" | null>(null);
  const [reasons, setReasons] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const editorRef = useRef<HTMLTextAreaElement>(null);

  function flash(msg: string): void {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  }

  async function runAgent(): Promise<void> {
    setBusy("agent");
    try {
      const res = await fetch("/api/ai/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ticketId: ticket.id }),
      });
      const body = (await res.json()) as { run?: RunResult; error?: { message: string } };
      if (!res.ok || !body.run) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      setRun(body.run);
      setDraft(body.run.draftResponse);
      flash("Agent run complete");
    } catch (err) {
      flash(`Run failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      setBusy(null);
    }
  }

  async function refreshRun(): Promise<void> {
    if (!run) return;
    const res = await fetch(`/api/runs/${run.id}`);
    if (!res.ok) return;
    const body = (await res.json()) as { run: RunResult };
    setRun(body.run);
  }

  async function finalize(): Promise<void> {
    if (!run || draft.trim().length === 0) return;
    setBusy("finalize");
    try {
      const res = await fetch("/api/finalize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId: run.id, response: draft, closeTicket }),
      });
      if (!res.ok) {
        const body = (await res.json()) as { error?: { message: string } };
        throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      }
      flash(closeTicket ? "Reply logged and ticket closed" : "Reply logged");
    } catch (err) {
      flash(`Failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      setBusy(null);
    }
  }

  async function submitFeedback(): Promise<void> {
    if (!run || rating === null) return;
    setBusy("feedback");
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId: run.id, rating, reasons: [...reasons], note }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      flash("Feedback recorded");
    } catch (err) {
      flash(`Failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      setBusy(null);
    }
  }

  function insertCitation(ref: string): void {
    const el = editorRef.current;
    const token = `[${ref}] `;
    if (!el) {
      setDraft((d) => d + token);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const next = draft.slice(0, start) + token + draft.slice(start);
    setDraft(next);
  }

  const confidencePct = run ? Math.round(run.confidence * 100) : 0;
  const confClass = !run ? "" : run.confidence >= 0.75 ? "good" : run.confidence >= 0.62 ? "warn" : "bad";
  const caps = ROLE_CAPABILITIES[role];
  const evidenceByKind = useMemo(() => {
    const groups: Record<string, typeof evidence> = {};
    const evidence = run?.evidence ?? [];
    for (const e of evidence) {
      (groups[e.kind] ??= []).push(e);
    }
    return groups;
  }, [run]);

  return (
    <div className="workspace">
      {toast ? (
        <div
          style={{
            position: "fixed",
            top: 60,
            right: 20,
            zIndex: 100,
            background: "var(--panel-3)",
            border: "1px solid var(--accent)",
            color: "var(--text)",
            padding: "10px 16px",
            borderRadius: 8,
          }}
        >
          {toast}
        </div>
      ) : null}

      {/* ---- left rail: customer request + context ---- */}
      <div className="stack ws-context">
        <div className="card">
          <h3>
            <span className="step">1</span> Customer request
          </h3>
          <dl className="kv">
            <dt>Ref</dt>
            <dd>{ticket.ref}</dd>
            <dt>Channel</dt>
            <dd>{ticket.channel}</dd>
            <dt>Priority</dt>
            <dd>{ticket.priority}</dd>
            <dt>Status</dt>
            <dd>{ticket.status}</dd>
          </dl>
          <p style={{ fontWeight: 600, marginBottom: 4 }}>{ticket.subject}</p>
          <p className="muted" style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>
            {ticket.body}
          </p>
        </div>

        {customer ? (
          <div className="card">
            <h3>Customer</h3>
            <dl className="kv">
              <dt>Name</dt>
              <dd>{customer.name}</dd>
              <dt>Email</dt>
              <dd>{customer.email}</dd>
              <dt>Tier</dt>
              <dd>
                <span className={`chip ${customer.tier === "premium" ? "accent" : ""}`}>
                  {customer.tier}
                </span>
              </dd>
              <dt>LTV</dt>
              <dd>${(customer.lifetimeValueCents / 100).toLocaleString("en-US")}</dd>
            </dl>
          </div>
        ) : null}

        <div className="card">
          <h3>Orders</h3>
          {orders.length === 0 ? <div className="empty">No orders</div> : null}
          {orders.map((o) => (
            <div key={o.id} className="evidence-item">
              <div className="ev-head">
                <b className="mono">{o.orderNumber}</b>
                <span className="chip">{o.status}</span>
                <span className="dim mono" style={{ marginLeft: "auto" }}>
                  ${(o.totalCents / 100).toFixed(2)}
                </span>
              </div>
              <div className="snippet">
                {o.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}
                {o.deliveredAt ? ` · delivered ${o.deliveredAt.slice(0, 10)}` : ""}
                {o.estimatedDelivery && !o.deliveredAt ? ` · ETA ${o.estimatedDelivery.slice(0, 10)}` : ""}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ---- middle: draft editor ---- */}
      <div className="stack">
        {ticket.trustFlagged || run?.trustFlagged ? (
          <div className="banner">
            <b>Prompt-injection patterns detected:</b>{" "}
            <span className="mono">{(run?.injectionPatterns ?? ticket.injectionPatterns).join(", ")}</span>
            {run?.safeMode ? " — agent ran in safe mode: no write actions proposed." : ""}
          </div>
        ) : null}

        <div className="card">
          <div className="row spread mb8">
            <h3 style={{ margin: 0 }}>
              <span className="step">3</span> Grounded draft
            </h3>
            <button
              className="btn primary"
              disabled={busy !== null}
              onClick={() => void runAgent()}
            >
              {busy === "agent" ? "Running…" : run ? "Regenerate" : "Run AI copilot"}
            </button>
          </div>

          {run ? (
            <>
              <div className="row mb8">
                <span className={`chip ${confClass}`}>confidence {confidencePct}%</span>
                <div className="confidence-bar" style={{ flex: 1 }}>
                  <div
                    style={{
                      width: `${confidencePct}%`,
                      background:
                        confClass === "good" ? "var(--good)" : confClass === "warn" ? "var(--warn)" : "var(--bad)",
                    }}
                  />
                </div>
                <span className="dim mono">
                  intent {run.intent} ({Math.round(run.intentConfidence * 100)}%)
                </span>
              </div>
              <div className="row mb8 dim" style={{ fontSize: 11 }}>
                <span className="mono">
                  {run.provider}:{run.model}
                </span>
                <span className="mono">{run.tokensIn}→{run.tokensOut} tok</span>
                <span className="mono">${(run.costMicroUsd / 1_000_000).toFixed(6)}</span>
                <span className="mono">{run.latencyMs}ms</span>
                {run.unsupportedClaims.length > 0 ? (
                  <span className="chip bad">{run.unsupportedClaims.length} ungrounded claims</span>
                ) : (
                  <span className="chip good">all claims grounded</span>
                )}
              </div>

              {run.unsupportedClaims.length > 0 ? (
                <div className="banner info">
                  {run.unsupportedClaims.map((u, i) => (
                    <div key={i}>
                      <b className="mono">[{u.kind}]</b> “{u.claim}” not found in evidence —{" "}
                      <i>“{u.sentence.slice(0, 120)}…”</i>
                    </div>
                  ))}
                </div>
              ) : null}

              <textarea
                ref={editorRef}
                className="draft-editor"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                spellCheck={false}
              />

              {run.citations.length > 0 ? (
                <div className="row mt8">
                  <span className="dim" style={{ fontSize: 12 }}>
                    click to insert:
                  </span>
                  {run.citations.map((c) => (
                    <span key={c}>
                      <button
                        className="chip accent reason-chip"
                        onClick={() => insertCitation(c)}
                        title={`Insert [${c}]`}
                      >
                        [{c}]
                      </button>{" "}
                    </span>
                  ))}
                </div>
              ) : null}

              <div className="row mt8">
                <button
                  className="btn primary"
                  disabled={busy !== null || draft.trim().length === 0}
                  onClick={() => void finalize()}
                >
                  {busy === "finalize" ? "Saving…" : can(role, "action.execute") ? "Log reply" : "Log reply"}
                </button>
                <label className="row dim" style={{ fontSize: 13 }}>
                  <input
                    type="checkbox"
                    checked={closeTicket}
                    onChange={(e) => setCloseTicket(e.target.checked)}
                  />
                  close ticket
                </label>
                <button
                  className="btn right"
                  disabled={busy !== null || draft.trim().length === 0}
                  onClick={() => {
                    void navigator.clipboard.writeText(draft);
                    flash("Copied to clipboard");
                  }}
                >
                  Copy
                </button>
              </div>
            </>
          ) : (
            <div className="empty">
              No agent run yet. The copilot will classify intent, retrieve order + policy evidence,
              draft a cited reply and queue any write actions for human approval.
            </div>
          )}
        </div>

        <div className="card">
          <h3>Feedback</h3>
          <div className="feedback-bar">
            <button
              className={`btn sm ${rating === "up" ? "approve" : ""}`}
              disabled={!run}
              onClick={() => setRating(rating === "up" ? null : "up")}
            >
              ▲ Accurate
            </button>
            <button
              className={`btn sm ${rating === "down" ? "reject" : ""}`}
              disabled={!run}
              onClick={() => setRating(rating === "down" ? null : "down")}
            >
              ▼ Needs work
            </button>
            {FEEDBACK_REASONS.map((r) => (
              <span
                key={r}
                className={`chip reason-chip ${reasons.has(r) ? "on" : ""}`}
                onClick={() =>
                  setReasons((prev) => {
                    const n = new Set(prev);
                    if (n.has(r)) n.delete(r);
                    else n.add(r);
                    return n;
                  })
                }
              >
                {r.replace(/_/g, " ")}
              </span>
            ))}
          </div>
          <textarea
            className="draft-editor"
            style={{ minHeight: 60, marginTop: 10 }}
            placeholder="Optional note for the eval dataset…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="row mt8">
            <button
              className="btn sm"
              disabled={!run || rating === null || busy !== null}
              onClick={() => void submitFeedback()}
            >
              Submit feedback
            </button>
          </div>
        </div>
      </div>

      {/* ---- right rail: human gate, evidence, then technical trace (collapsed) ---- */}
      <div className="stack">
        <div className="card">
          <h3>
            <span className="step">4</span> Proposed actions · human gate
          </h3>
          {!run || run.suggestedActions.length === 0 ? (
            <div className="empty">
              No write actions proposed.
              <br />
              <span style={{ fontSize: 12 }}>
                Financial tools are approval-gated; READ tools auto-run in the trace below.
              </span>
            </div>
          ) : (
            run.suggestedActions.map((a) => (
              <ActionCard key={a.id} action={a} role={role} onChanged={() => void refreshRun()} />
            ))
          )}
          <div className="dim" style={{ fontSize: 11, marginTop: 8 }}>
            Your capabilities: {caps.join(", ")}
          </div>
        </div>

        {run ? (
          <>
            <div className="card">
              <h3>
                <span className="step">2</span> Evidence ({run.evidence.length})
              </h3>
              {(["order", "policy", "inventory"] as const).map((kind) =>
                (evidenceByKind[kind] ?? []).map((e) => (
                  <div key={`${e.kind}:${e.refId}`} className="evidence-item">
                    <div className="ev-head">
                      <span className="chip accent">{e.kind}</span>
                      <b className="mono" style={{ fontSize: 12 }}>
                        {e.label}
                      </b>
                      {e.score != null ? (
                        <span className="score-track right">
                          <div style={{ width: `${Math.round(Math.min(1, e.score) * 100)}%` }} />
                        </span>
                      ) : null}
                    </div>
                    <div className="snippet">{e.snippet}</div>
                  </div>
                )),
              )}
            </div>
            <details className="card trace-details">
              <summary>
                Technical trace ({run.spans.length} steps) — classify, tool calls, retrieval, grounding,
                tokens & cost
              </summary>
              <Trace spans={run.spans} />
            </details>
          </>
        ) : null}
      </div>
    </div>
  );
}
