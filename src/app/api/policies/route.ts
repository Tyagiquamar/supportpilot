import { z } from "zod";
import { handleRoute, jsonOk } from "@/lib/logger";
import { searchPolicies } from "@/lib/retriever";
import { listPolicies } from "@/lib/repo";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({ q: z.string().optional(), k: z.coerce.number().int().min(1).max(10).optional() });

export async function GET(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("ticket.read");
    const url = new URL(req.url);
    const qp = QuerySchema.parse(Object.fromEntries(url.searchParams));
    if (!qp.q || qp.q.trim().length === 0) {
      const all = await listPolicies();
      return jsonOk({ via: null, results: all.map((p) => ({ policy: p, score: null })) });
    }
    const hits = await searchPolicies(qp.q, qp.k ?? 6);
    return jsonOk({ via: hits[0]?.via ?? null, results: hits.map((h) => ({ policy: h.policy, score: h.score })) });
  });
}
