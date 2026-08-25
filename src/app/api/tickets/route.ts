import { z } from "zod";
import { handleRoute, jsonOk } from "@/lib/logger";
import { listTickets } from "@/lib/repo";
import { requireCapability } from "@/lib/session";

export const dynamic = "force-dynamic";

const QuerySchema = z.object({
  status: z.enum(["open", "pending", "closed"]).optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export async function GET(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    await requireCapability("ticket.read");
    const url = new URL(req.url);
    const qp = QuerySchema.parse(Object.fromEntries(url.searchParams));
    const result = await listTickets({
      status: qp.status,
      cursor: qp.cursor ?? null,
      limit: qp.limit,
    });
    return jsonOk(result);
  });
}
