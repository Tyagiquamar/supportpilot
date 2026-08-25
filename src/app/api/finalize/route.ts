import { z } from "zod";
import { handleRoute, jsonOk, readJson } from "@/lib/logger";
import { finalizeRun } from "@/lib/runs";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  runId: z.string().uuid(),
  response: z.string().min(1).max(20_000),
  closeTicket: z.boolean().default(false),
});

export async function POST(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    const user = await requireCapability("ticket.reply");
    const body = await readJson(req, BodySchema);
    await finalizeRun(body.runId, body.response, user.id, body.closeTicket);
    return jsonOk({ ok: true });
  });
}
