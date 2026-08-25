import { z } from "zod";
import { handleRoute, jsonOk, readJson } from "@/lib/logger";
import { decideAction } from "@/lib/runs";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const CtxSchema = z.object({ id: z.string().uuid() });
const BodySchema = z.object({ decision: z.enum(["approve", "reject"]) });

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handleRoute(req, async () => {
    const body = await readJson(req, BodySchema);
    const user =
      body.decision === "approve"
        ? await requireCapability("action.approve")
        : await requireCapability("action.reject");
    const { id } = CtxSchema.parse(await ctx.params);
    const result = await decideAction(id, user.id, user.name, body.decision);
    return jsonOk(result);
  });
}
