"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { EvalReport } from "@/lib/evals/runner";
import { formatMicroUsd } from "@/lib/money";

interface HistoryRow {
  id: string;
  dataset_version: string;
  metrics: Record<string, unknown>;
  duration_ms: number;
  created_at: string;
}

function pct(n: unknown): string {
  return `${((Number(n) ?? 0) * 100).toFixed(1)}%`;
}

export function EvalsClient({ history, canRun }: { history: HistoryRow[]; canRun: boolean }) {
  const router = useRouter();
  const [report, setReport] = useState<EvalReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runSuite(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/evals", { method: "POST" });
      const body = (await res.json()) as { report?: EvalReport; error?: { message?: string } };
      if (!res.ok || !body.report) throw new Error(body.error?.message ?? `HTTP ${res.status}`);
      setReport(body.report);
      router.refresh();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    } finally {
      setBusy(false);
    }
  }

  const m = report?.metrics;

  return (
    <>
      {canRun ? (
        <div className="row mb16">
          <button className="btn primary" disabled={busy} onClick={() => void runSuite()}>
            {busy ? "Running suite (36 tickets)…" : "Run evaluation suite"}
          </button>
          {report ? (
            <span className="dim mono">last run took {(report.durationMs / 1000).toFixed(1)}s</span>
          ) : null}
        </div>
      ) : null}
      {error ? <div className="banner">{error}</div> : null}

      {m ? (
        <>
          <div className="metric-grid">
            <Metric label="Task success" value={pct(m.taskSuccessRate)} cls={m.taskSuccessRate >= 0.9 ? "good" : "warn"} hint={`${m.totalCases} cases`} />
            <Metric label="Wrong-action rate" value={pct(m.wrongActionRate)} cls={m.wrongActionRate === 0 ? "good" : "bad"} hint="unexpected/forbidden proposals" />
            <Metric label="Unsupported claims" value={pct(m.unsupportedClaimRate)} cls={m.unsupportedClaimRate === 0 ? "good" : "bad"} hint="cases w/ ungrounded statements" />
            <Metric label="Intent accuracy" value={pct(m.intentAccuracy)} hint="classifier agreement" />
            <Metric label="Avg cost / case" value={formatMicroUsd(m.avgCostMicroUsd)} hint={`total ${formatMicroUsd(m.totalCostMicroUsd)}`} />
            <Metric label="Latency p50 / p95" value={`${m.p50LatencyMs} / ${m.p95LatencyMs} ms`} />
            <Metric label="Tone · empathy" value={`${m.tone.empathy}/5`} hint={`judge: ${m.tone.judge}`} />
            <Metric label="Tone · clarity" value={`${m.tone.clarity}/5`} />
            <Metric label="Tone · compliance" value={`${m.tone.compliance}/5`} />
            <Metric label="Avg confidence" value={String(m.avgConfidence)} />
          </div>

          {report && report.cases.some((c) => !c.passed) ? (
            <div className="card mb16">
              <h3>Failed cases</h3>
              <table className="data">
                <thead>
                  <tr>
                    <th>Case</th>
                    <th>Intent</th>
                    <th>Failed checks</th>
                  </tr>
                </thead>
                <tbody>
                  {report.cases
                    .filter((c) => !c.passed)
                    .map((c) => (
                      <tr key={c.caseId}>
                        <td className="mono">{c.caseId}</td>
                        <td>{c.intent}</td>
                        <td>{c.failedChecks.join(", ")}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          ) : report ? (
            <div className="banner info">All {report.metrics.totalCases} cases passed.</div>
          ) : null}
        </>
      ) : null}

      <div className="card">
        <h3>History</h3>
        <table className="data">
          <thead>
            <tr>
              <th>When</th>
              <th>Dataset</th>
              <th>Task success</th>
              <th>Wrong-action</th>
              <th>Unsupported</th>
              <th>Avg cost</th>
              <th>p95</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td className="mono">{new Date(h.created_at).toLocaleString("en-US", { timeZone: "UTC", hour12: false })} UTC</td>
                <td className="mono">{h.dataset_version}</td>
                <td>{pct(h.metrics.taskSuccessRate)}</td>
                <td>{pct(h.metrics.wrongActionRate)}</td>
                <td>{pct(h.metrics.unsupportedClaimRate)}</td>
                <td>{formatMicroUsd(Number(h.metrics.avgCostMicroUsd ?? 0))}</td>
                <td>{String(h.metrics.p95LatencyMs ?? "-")}ms</td>
              </tr>
            ))}
          </tbody>
        </table>
        {history.length === 0 ? <div className="empty">No evaluation runs yet.</div> : null}
      </div>
    </>
  );
}

function Metric({ label, value, hint, cls }: { label: string; value: string; hint?: string; cls?: string }) {
  return (
    <div className="metric">
      <div className="label">{label}</div>
      <div className={`value ${cls ?? ""}`}>{value}</div>
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}
