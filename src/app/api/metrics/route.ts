import { z } from "zod";
import { handleRoute, jsonOk } from "@/lib/logger";
import { query, queryOne } from "@/lib/db";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({ days: z.coerce.number().int().min(1).max(365).optional() });

export async function GET(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("ticket.read");
    const url = new URL(req.url);
    const qp = QuerySchema.parse(Object.fromEntries(url.searchParams));
    const days = qp.days ?? 30;

    const totals = await queryOne<Record<string, unknown>>(
      `SELECT COUNT(*)::int AS runs,
              COALESCE(SUM(cost_micro_usd), 0)::int AS total_cost,
              COALESCE(AVG(latency_ms), 0) AS avg_latency,
              COALESCE(SUM(tokens_in + tokens_out), 0)::int AS tokens
       FROM agent_runs
       WHERE created_at > now() - ($1 || ' days')::interval`,
      [String(days)],
    );

    const latency = await query<{ latency_ms: number }>(
      `SELECT latency_ms FROM agent_runs WHERE created_at > now() - ($1 || ' days')::interval ORDER BY latency_ms`,
      [String(days)],
    );
    const lats = latency.map((r) => Number(r.latency_ms));
    const pick = (p: number): number =>
      lats.length === 0 ? 0 : lats[Math.min(lats.length - 1, Math.max(0, Math.ceil((p / 100) * lats.length) - 1))]!;

    const feedback = await queryOne<Record<string, unknown>>(
      `SELECT COUNT(*) FILTER (WHERE rating = 'up')::int AS up,
              COUNT(*) FILTER (WHERE rating = 'down')::int AS down
       FROM feedback WHERE created_at > now() - ($1 || ' days')::interval`,
      [String(days)],
    );

    const pending = await queryOne<Record<string, unknown>>(
      `SELECT COUNT(*)::int AS n FROM suggested_actions WHERE status = 'proposed'`,
    );

    const latestEval = await queryOne<Record<string, unknown>>(
      `SELECT metrics, created_at FROM eval_runs ORDER BY created_at DESC LIMIT 1`,
    );

    return jsonOk({
      windowDays: days,
      runs: Number(totals?.runs ?? 0),
      totalCostMicroUsd: Number(totals?.total_cost ?? 0),
      tokens: Number(totals?.tokens ?? 0),
      latency: { p50: pick(50), p95: pick(95), avgMs: Math.round(Number(totals?.avg_latency ?? 0)) },
      feedback: { up: Number(feedback?.up ?? 0), down: Number(feedback?.down ?? 0) },
      pendingApprovals: Number(pending?.n ?? 0),
      latestEval: latestEval?.metrics ?? null,
      latestEvalAt: latestEval ? new Date(latestEval.created_at as Date).toISOString() : null,
    });
  });
}
