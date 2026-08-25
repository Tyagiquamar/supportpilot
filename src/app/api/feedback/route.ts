import { z } from "zod";
import { handleRoute, jsonOk, readJson } from "@/lib/logger";
import { saveFeedback } from "@/lib/runs";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const REASONS = [
  "wrong_tone",
  "wrong_policy",
  "missing_context",
  "hallucination",
  "wrong_action",
  "great_draft",
] as const;

const BodySchema = z.object({
  runId: z.string().uuid(),
  rating: z.enum(["up", "down"]),
  reasons: z.array(z.enum(REASONS)).default([]),
  note: z.string().max(2000).default(""),
});

export async function POST(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    const user = await requireCapability("ticket.read");
    const body = await readJson(req, BodySchema);
    await saveFeedback({
      runId: body.runId,
      rating: body.rating,
      reasons: body.reasons,
      note: body.note,
      userId: user.id,
    });
    return jsonOk({ ok: true }, { status: 201 });
  });
}
