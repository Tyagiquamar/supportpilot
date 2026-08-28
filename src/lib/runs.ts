import { query, queryOne, getPool } from "./db";
import { getConfig } from "./config";
import { runTool } from "./tools/registry";
import { conflict, notFound } from "./errors";
import { isDemoMode } from "./demo";
import {
  demoDecideAction,
  demoExecuteAction,
  demoFinalizeRun,
  demoGetRunComposite,
  demoLatestRunForTicket,
  demoListAuditEvents,
  demoListEvalRuns,
  demoListPendingActions,
  demoSaveFeedback,
} from "./demo/store";
import { getUser } from "./repo";
import type {
  ActionStatus,
  EvidenceRef,
  Intent,
  RunResult,
  SuggestedAction,
  TraceSpan,
  UnsupportedClaim,
} from "./domain";

interface RunRow extends Record<string, unknown> {
  id: string;
  ticket_id: string;
  status: string;
  intent: string;
  intent_confidence: number;
  confidence: number;
  confidence_breakdown: Record<string, number>;
  draft_response: string;
  final_response: string | null;
  citations: string[] | null;
  unsupported_claims: UnsupportedClaim[] | null;
  trust_flagged: boolean;
  injection_patterns: string[] | null;
  safe_mode: boolean;
  model: string;
  provider: string;
  tokens_in: number;
  tokens_out: number;
  cost_micro_usd: number;
  latency_ms: number;
  error: string | null;
  created_at: Date;
}

export async function insertRun(
  run: RunResult & { createdBy: string | null },
): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO agent_runs
      (ticket_id, status, intent, intent_confidence, confidence, confidence_breakdown,
       draft_response, citations, unsupported_claims, trust_flagged, injection_patterns, safe_mode,
       model, provider, tokens_in, tokens_out, cost_micro_usd, latency_ms, error, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
     RETURNING id`,
    [
      run.ticketId,
      run.status,
      run.intent,
      run.intentConfidence,
      run.confidence,
      JSON.stringify(run.confidenceBreakdown),
      run.draftResponse,
      run.citations,
      JSON.stringify(run.unsupportedClaims),
      run.trustFlagged,
      run.injectionPatterns,
      run.safeMode,
      run.model,
      run.provider,
      run.tokensIn,
      run.tokensOut,
      run.costMicroUsd,
      run.latencyMs,
      run.error,
      run.createdBy,
    ],
  );
  return rows[0]!.id;
}

export async function insertSpans(runId: string, spans: TraceSpan[]): Promise<void> {
  if (spans.length === 0) return;
  const values: unknown[] = [];
  const tuples = spans.map((s, i) => {
    const base = i * 11;
    values.push(
      runId,
      s.seq,
      s.kind,
      s.name,
      JSON.stringify(s.input ?? null),
      JSON.stringify(s.output ?? null),
      s.tokensIn,
      s.tokensOut,
      s.costMicroUsd,
      s.latencyMs,
      s.startedAt,
    );
    return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6},$${base + 7},$${base + 8},$${base + 9},$${base + 10},$${base + 11})`;
  });
  await query(
    `INSERT INTO run_spans (run_id, seq, kind, name, input, output, tokens_in, tokens_out, cost_micro_usd, latency_ms, started_at)
     VALUES ${tuples.join(",")}`,
    values,
  );
}

export async function insertEvidence(runId: string, refs: EvidenceRef[]): Promise<void> {
  for (const e of refs) {
    await query(
      `INSERT INTO run_evidence (run_id, kind, ref_id, label, snippet, score)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [runId, e.kind, e.refId, e.label, e.snippet, e.score],
    );
  }
}

export interface InsertActionInput {
  runId: string;
  ticketId: string;
  tool: "refund_preview" | "cancel_order_preview";
  params: Record<string, unknown>;
  effectSummary: string;
  risk?: "low" | "medium" | "high";
}

export async function insertSuggestedAction(input: InsertActionInput): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO suggested_actions (run_id, ticket_id, tool, params, effect_summary, risk)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [input.runId, input.ticketId, input.tool, JSON.stringify(input.params), input.effectSummary, input.risk ?? "high"],
  );
  return rows[0]!.id;
}

function mapAction(r: Record<string, unknown>): SuggestedAction {
  return {
    id: r.id as string,
    runId: r.run_id as string,
    ticketId: r.ticket_id as string,
    tool: r.tool as SuggestedAction["tool"],
    params: (r.params as Record<string, unknown>) ?? {},
    effectSummary: r.effect_summary as string,
    risk: (r.risk as SuggestedAction["risk"]) ?? "high",
    requiresApproval: Boolean(r.requires_approval),
    status: r.status as ActionStatus,
    createdByAi: Boolean(r.created_by_ai),
    decidedBy: (r.decided_by as string | null) ?? null,
    decidedByName: (r.decided_by_name as string | null) ?? null,
    decidedAt: r.decided_at ? new Date(r.decided_at as Date).toISOString() : null,
    executedResult: (r.executed_result as Record<string, unknown> | null) ?? null,
    createdAt: new Date(r.created_at as Date).toISOString(),
  };
}

export async function getRunComposite(runId: string): Promise<RunResult | null> {
  if (isDemoMode()) return demoGetRunComposite(runId);
  const row = await queryOne<RunRow>(`SELECT * FROM agent_runs WHERE id = $1`, [runId]);
  if (!row) return null;
  const spanRows = await query<Record<string, unknown>>(
    `SELECT * FROM run_spans WHERE run_id = $1 ORDER BY seq`,
    [runId],
  );
  const evidenceRows = await query<Record<string, unknown>>(
    `SELECT * FROM run_evidence WHERE run_id = $1 ORDER BY kind, ref_id`,
    [runId],
  );
  const actionRows = await query<Record<string, unknown>>(
    `SELECT sa.*, u.name AS decided_by_name
     FROM suggested_actions sa LEFT JOIN users u ON u.id = sa.decided_by
     WHERE sa.run_id = $1 ORDER BY sa.created_at`,
    [runId],
  );
  return {
    id: row.id,
    ticketId: row.ticket_id,
    status: row.status as RunResult["status"],
    intent: row.intent as Intent,
    intentConfidence: Number(row.intent_confidence),
    confidence: Number(row.confidence),
    confidenceBreakdown: row.confidence_breakdown ?? {},
    draftResponse: row.draft_response,
    citations: row.citations ?? [],
    unsupportedClaims: row.unsupported_claims ?? [],
    evidence: evidenceRows.map((e) => ({
      kind: e.kind as EvidenceRef["kind"],
      refId: e.ref_id as string,
      label: e.label as string,
      snippet: e.snippet as string,
      score: e.score == null ? null : Number(e.score),
    })),
    suggestedActions: actionRows.map(mapAction),
    trustFlagged: Boolean(row.trust_flagged),
    injectionPatterns: row.injection_patterns ?? [],
    safeMode: Boolean(row.safe_mode),
    model: row.model,
    provider: row.provider,
    tokensIn: Number(row.tokens_in),
    tokensOut: Number(row.tokens_out),
    costMicroUsd: Number(row.cost_micro_usd),
    latencyMs: Number(row.latency_ms),
    spans: spanRows.map((s) => ({
      seq: Number(s.seq),
      kind: s.kind as TraceSpan["kind"],
      name: s.name as string,
      input: s.input,
      output: s.output,
      tokensIn: Number(s.tokens_in),
      tokensOut: Number(s.tokens_out),
      costMicroUsd: Number(s.cost_micro_usd),
      latencyMs: Number(s.latency_ms),
      startedAt: new Date(s.started_at as Date).toISOString(),
    })),
    createdAt: new Date(row.created_at).toISOString(),
    error: row.error,
  };
}

export async function latestRunForTicket(ticketId: string): Promise<RunResult | null> {
  if (isDemoMode()) return demoLatestRunForTicket(ticketId);
  const r = await queryOne<{ id: string }>(
    `SELECT id FROM agent_runs WHERE ticket_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [ticketId],
  );
  return r ? getRunComposite(r.id) : null;
}

export interface DecisionResult {
  action: SuggestedAction;
  preview: Record<string, unknown> | null;
}

export async function decideAction(
  actionId: string,
  actorId: string,
  actorName: string,
  decision: "approve" | "reject",
): Promise<DecisionResult> {
  if (isDemoMode()) return demoDecideAction(actionId, actorId, actorName, decision);
  const cfg = getConfig();
  void cfg;
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const res = await client.query<Record<string, unknown>>(
      `SELECT * FROM suggested_actions WHERE id = $1 FOR UPDATE`,
      [actionId],
    );
    const row = res.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      throw notFound("Action not found");
    }
    if (row.status !== "proposed") {
      await client.query("ROLLBACK");
      throw conflict(`Action is already '${row.status}' and cannot be re-decided`);
    }
    const newStatus: ActionStatus = decision === "approve" ? "approved" : "rejected";
    const updated = await client.query<Record<string, unknown>>(
      `UPDATE suggested_actions SET status=$2, decided_by=$3, decided_at=now() WHERE id=$1 RETURNING *`,
      [actionId, newStatus, actorId],
    );

    let preview: Record<string, unknown> | null = null;
    if (decision === "approve") {
      const toolResult = await runTool(
        row.tool as "refund_preview" | "cancel_order_preview",
        row.params,
        { via: "human_approval", actorId },
      );
      preview = toolResult.output;
      await client.query(`UPDATE suggested_actions SET preview_result=$2 WHERE id=$1`, [
        actionId,
        JSON.stringify(preview),
      ]);
    }

    await client.query(
      `INSERT INTO audit_events (actor_id, actor_name, entity, entity_id, action, meta)
       VALUES ($1,$2,'suggested_action',$3,$4,$5)`,
      [
        actorId,
        actorName,
        actionId,
        decision === "approve" ? "approve" : "reject",
        JSON.stringify({ tool: row.tool, params: row.params }),
      ],
    );
    await client.query("COMMIT");
    const merged = { ...updated.rows[0]!, decided_by_name: actorName };
    return { action: mapAction(merged), preview };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback failure after connection loss
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function executeAction(
  actionId: string,
  actorId: string,
  actorName: string,
): Promise<DecisionResult & { simulated: boolean }> {
  if (isDemoMode()) return demoExecuteAction(actionId, actorId, actorName);
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const res = await client.query<Record<string, unknown>>(
      `SELECT * FROM suggested_actions WHERE id = $1 FOR UPDATE`,
      [actionId],
    );
    const row = res.rows[0];
    if (!row) {
      await client.query("ROLLBACK");
      throw notFound("Action not found");
    }
    if (row.status !== "approved") {
      await client.query("ROLLBACK");
      throw conflict(
        `Only approved actions can be executed (current status: '${row.status}'). Approval by a human is required first.`,
      );
    }
    const executedResult = {
      simulated: true,
      note:
        "Portfolio demo build: no financial rails are connected. This records the human-approved decision; no refund was issued and no order was mutated.",
      preview: row.preview_result,
      executedAt: new Date().toISOString(),
    };
    const updated = await client.query<Record<string, unknown>>(
      `UPDATE suggested_actions SET status='executed_simulated', executed_result=$2 WHERE id=$1 RETURNING *`,
      [actionId, JSON.stringify(executedResult)],
    );
    await client.query(
      `INSERT INTO audit_events (actor_id, actor_name, entity, entity_id, action, meta)
       VALUES ($1,$2,'suggested_action',$3,'execute_simulated',$4)`,
      [actorId, actorName, actionId, JSON.stringify({ tool: row.tool })],
    );
    await client.query("COMMIT");
    return {
      action: mapAction(updated.rows[0]!),
      preview: (row.preview_result as Record<string, unknown>) ?? null,
      simulated: true,
    };
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function listPendingActions(): Promise<Array<SuggestedAction & { ticketRef: string; ticketSubject: string }>> {
  if (isDemoMode()) return demoListPendingActions();
  const rows = await query<Record<string, unknown>>(
    `SELECT sa.*, u.name AS decided_by_name, t.ref AS ticket_ref, t.subject AS ticket_subject
     FROM suggested_actions sa
     JOIN tickets t ON t.id = sa.ticket_id
     LEFT JOIN users u ON u.id = sa.decided_by
     ORDER BY CASE sa.status WHEN 'proposed' THEN 0 ELSE 1 END, sa.created_at DESC
     LIMIT 100`,
  );
  return rows.map((r) => ({
    ...mapAction(r),
    ticketRef: r.ticket_ref as string,
    ticketSubject: r.ticket_subject as string,
  }));
}

export async function finalizeRun(
  runId: string,
  response: string,
  actorId: string,
  closeTicket: boolean,
): Promise<void> {
  if (isDemoMode()) {
    const user = await getUser(actorId);
    demoFinalizeRun(runId, response, user ?? { id: actorId, name: "unknown", email: "", role: "agent" }, closeTicket);
    return;
  }
  const run = await queryOne<{ ticket_id: string }>(`SELECT ticket_id FROM agent_runs WHERE id=$1`, [runId]);
  if (!run) throw notFound("Run not found");
  await query(
    `UPDATE agent_runs SET final_response=$2, finalized_by=$3, finalized_at=now() WHERE id=$1`,
    [runId, response, actorId],
  );
  if (closeTicket) {
    await query(`UPDATE tickets SET status='closed' WHERE id=$1`, [run.ticket_id]);
  }
  const user = await queryOne<{ name: string }>(`SELECT name FROM users WHERE id=$1`, [actorId]);
  await query(
    `INSERT INTO audit_events (actor_id, actor_name, entity, entity_id, action, meta)
     VALUES ($1,$2,'agent_run',$3,'finalize',$4)`,
    [actorId, user?.name ?? "unknown", runId, JSON.stringify({ closeTicket })],
  );
}

export async function saveFeedback(input: {
  runId: string;
  rating: "up" | "down";
  reasons: string[];
  note: string;
  userId: string;
}): Promise<void> {
  if (isDemoMode()) {
    demoSaveFeedback(input);
    return;
  }
  const run = await queryOne<{ id: string }>(`SELECT id FROM agent_runs WHERE id=$1`, [input.runId]);
  if (!run) throw notFound("Run not found");
  await query(
    `INSERT INTO feedback (run_id, rating, reasons, note, created_by) VALUES ($1,$2,$3,$4,$5)`,
    [input.runId, input.rating, input.reasons, input.note, input.userId],
  );
}

export async function saveEvalRun(input: {
  datasetVersion: string;
  metrics: Record<string, unknown>;
  results: Record<string, unknown>;
  durationMs: number;
}): Promise<string> {
  const rows = await query<{ id: string }>(
    `INSERT INTO eval_runs (dataset_version, metrics, results, duration_ms) VALUES ($1,$2,$3,$4) RETURNING id`,
    [input.datasetVersion, JSON.stringify(input.metrics), JSON.stringify(input.results), input.durationMs],
  );
  return rows[0]!.id;
}

export async function listEvalRuns(limit = 10): Promise<Array<Record<string, unknown>>> {
  if (isDemoMode()) return demoListEvalRuns(limit);
  return query<Record<string, unknown>>(
    `SELECT id, dataset_version, metrics, duration_ms, created_at FROM eval_runs ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
}

export async function listAuditEvents(limit = 50): Promise<Array<Record<string, unknown>>> {
  if (isDemoMode()) return demoListAuditEvents(limit);
  return query<Record<string, unknown>>(
    `SELECT * FROM audit_events ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );
}
