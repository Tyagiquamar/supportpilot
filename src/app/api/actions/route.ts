import { handleRoute, jsonOk } from "@/lib/logger";
import { listPendingActions } from "@/lib/runs";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("ticket.read");
    const actions = await listPendingActions();
    return jsonOk({ actions });
  });
}
