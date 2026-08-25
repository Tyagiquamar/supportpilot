import { z } from "zod";
import { handleRoute, jsonOk } from "@/lib/logger";
import { getRunComposite } from "@/lib/runs";
import { requireCapability } from "@/lib/session";
import { notFound } from "@/lib/errors";

export const dynamic = "force-dynamic";

const CtxSchema = z.object({ id: z.string().uuid() });

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("ticket.read");
    const { id } = CtxSchema.parse(await ctx.params);
    const run = await getRunComposite(id);
    if (!run) throw notFound("Run not found");
    return jsonOk({ run });
  });
}
