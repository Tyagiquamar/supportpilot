import { z } from "zod";
import { handleRoute, jsonOk, readJson } from "@/lib/logger";
import { runAgent } from "@/lib/agent/orchestrator";
import { isDemoMode } from "@/lib/demo";
import { demoRunAgent } from "@/lib/demo/store";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const BodySchema = z.object({ ticketId: z.string().uuid() });

export async function POST(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    const user = await requireCapability("ai.draft.run");
    const { ticketId } = await readJson(req, BodySchema);
    const run = isDemoMode() ? demoRunAgent(ticketId, user) : await runAgent({ ticketId, actorId: user.id });
    return jsonOk({ run }, { status: 201 });
  });
}
