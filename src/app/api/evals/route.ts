import { handleRoute, jsonOk } from "@/lib/logger";
import { listEvalRuns } from "@/lib/runs";
import { runEvalSuite } from "@/lib/evals/runner";
import { requireCapability } from "@/lib/session";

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
    const report = await runEvalSuite({});
    return jsonOk({ report }, { status: 201 });
  });
}
