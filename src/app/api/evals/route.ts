import { handleRoute, jsonOk } from "@/lib/logger";
import { listEvalRuns } from "@/lib/runs";
import { runEvalSuite } from "@/lib/evals/runner";
import { requireCapability } from "@/lib/session";
import { isDemoMode } from "@/lib/demo";
import { badRequest } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("ticket.read");
    const runs = await listEvalRuns(10);
    return jsonOk({ history: runs });
  });
}

export async function POST(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("evals.run");
    if (isDemoMode()) {
      throw badRequest("Demo mode serves a captured eval report; run `npm run eval` against the full stack to re-grade.");
    }
    const report = await runEvalSuite({});
    return jsonOk({ report }, { status: 201 });
  });
}
