import { z } from "zod";
import { handleRoute, jsonOk } from "@/lib/logger";
import { executeAction } from "@/lib/runs";
import { requireCapability } from "@/lib/session";
import { getConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

const CtxSchema = z.object({ id: z.string().uuid() });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handleRoute(req, async () => {
    const user = await requireCapability("action.execute");
    const { id } = CtxSchema.parse(await ctx.params);
    const result = await executeAction(id, user.id, user.name);
    const cfg = getConfig();
    return jsonOk({
      ...result,
      realExecutionEnabled: cfg.ALLOW_REAL_EXECUTION,
      note:
        "Demo build: recorded as executed_simulated. No financial rails are connected and nothing was charged or refunded.",
    });
  });
}
