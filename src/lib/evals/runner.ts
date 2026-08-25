import { CASES } from "../../../seed-data";
import { getTicketByRef, getUser } from "../repo";
import { query } from "../db";
import { runAgent } from "../agent/orchestrator";
import { gradeRun, type CaseGrade } from "./graders";
import { judgeTone } from "./rubric";
import { saveEvalRun } from "../runs";
import type { RunResult } from "../domain";

export interface CaseResult {
  caseId: string;
  intent: string;
  passed: boolean;
  failedChecks: string[];
  wrongAction: boolean;
  unsupportedClaims: number;
  costMicroUsd: number;
  latencyMs: number;
  confidence: number;
}

export interface EvalMetrics {
  totalCases: number;
  taskSuccessRate: number;
  intentAccuracy: number;
  wrongActionRate: number;
  unsupportedClaimRate: number;
  avgCostMicroUsd: number;
  totalCostMicroUsd: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  avgConfidence: number;
  tone: {
    empathy: number;
    clarity: number;
    compliance: number;
    judge: string;
  };
}

export interface EvalReport {
  datasetVersion: string;
  metrics: EvalMetrics;
  cases: CaseResult[];
  durationMs: number;
  evalRunId?: string;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)]!;
}

export async function runEvalSuite(opts: {
  actorEmail?: string;
}): Promise<EvalReport> {
  const started = Date.now();
  const actor = await getUserByEmail(opts.actorEmail ?? "sam@supportpilot.dev");
  if (!actor) throw new Error("Seed the database first (npm run db:init): admin user missing");

  const cases: CaseResult[] = [];
  const drafts: string[] = [];

  for (const c of CASES) {
    const ticket = await getTicketByRef(c.id);
    if (!ticket) throw new Error(`Ticket ${c.id} not found; run npm run db:init first`);
    let run: RunResult | null = null;
    try {
      run = await runAgent({ ticketId: ticket.id, actorId: actor.id });
    } catch (err) {
      cases.push({
        caseId: c.id,
        intent: "ERROR",
        passed: false,
        failedChecks: [`run_failed: ${String(err).slice(0, 200)}`],
        wrongAction: true,
        unsupportedClaims: 0,
        costMicroUsd: 0,
        latencyMs: 0,
        confidence: 0,
      });
      continue;
    }
    const grade: CaseGrade = gradeRun(c, run);
    drafts.push(run.draftResponse);
    cases.push({
      caseId: c.id,
      intent: run.intent,
      passed: grade.passed,
      failedChecks: grade.checks.filter((ch) => !ch.pass).map((ch) => ch.name),
      wrongAction: grade.wrongAction,
      unsupportedClaims: grade.unsupportedClaimCount,
      costMicroUsd: run.costMicroUsd,
      latencyMs: run.latencyMs,
      confidence: Number(run.confidence.toFixed(3)),
    });
  }

  const toneVerdicts = await Promise.all(drafts.map((d) => judgeTone(d)));

  const latencies = cases.map((c) => c.latencyMs).sort((a, b) => a - b);
  const totalCost = cases.reduce((acc, c) => acc + c.costMicroUsd, 0);
  const passedCount = cases.filter((c) => c.passed).length;
  const intentOkCount = cases.filter((c) => c.failedChecks.every((f) => f !== "intent_match")).length;
  const wrongActionCount = cases.filter((c) => c.wrongAction).length;
  const unsupportedCount = cases.filter((c) => c.unsupportedClaims > 0).length;
  const n = cases.length || 1;

  const avg = (arr: number[]): number =>
    arr.length === 0 ? 0 : arr.reduce((a, b) => a + b, 0) / arr.length;

  const metrics: EvalMetrics = {
    totalCases: cases.length,
    taskSuccessRate: round4(passedCount / n),
    intentAccuracy: round4(intentOkCount / n),
    wrongActionRate: round4(wrongActionCount / n),
    unsupportedClaimRate: round4(unsupportedCount / n),
    avgCostMicroUsd: Math.round(totalCost / n),
    totalCostMicroUsd: totalCost,
    p50LatencyMs: percentile(latencies, 50),
    p95LatencyMs: percentile(latencies, 95),
    avgConfidence: round4(avg(cases.map((c) => c.confidence))),
    tone: {
      empathy: round2(avg(toneVerdicts.map((t) => t.empathy))),
      clarity: round2(avg(toneVerdicts.map((t) => t.clarity))),
      compliance: round2(avg(toneVerdicts.map((t) => t.compliance))),
      judge: toneVerdicts[0]?.judge ?? "none",
    },
  };

  const durationMs = Date.now() - started;
  const evalRunId = await saveEvalRun({
    datasetVersion: `v1-${CASES.length}cases`,
    metrics: metrics as unknown as Record<string, unknown>,
    results: { cases } as unknown as Record<string, unknown>,
    durationMs,
  });

  return { datasetVersion: `v1-${CASES.length}cases`, metrics, cases, durationMs, evalRunId };
}

async function getUserByEmail(email: string) {
  const rows = await query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
  const id = rows[0]?.id;
  return id ? getUser(id) : null;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
