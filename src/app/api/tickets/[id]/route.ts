import { z } from "zod";
import { handleRoute, jsonOk, readJson } from "@/lib/logger";
import { getCustomer, getTicket, listOrdersForCustomer } from "@/lib/repo";
import { latestRunForTicket } from "@/lib/runs";
import { requireCapability } from "@/lib/session";
import { notFound } from "@/lib/errors";
import type { Order } from "@/lib/domain";

export const dynamic = "force-dynamic";

const CtxSchema = z.object({ id: z.string().uuid() });

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  return handleRoute(req, async () => {
    const user = await requireCapability("ticket.read");
    const { id } = CtxSchema.parse(await ctx.params);
    const ticket = await getTicket(id);
    if (!ticket) throw notFound("Ticket not found");
    const customer = ticket.customerId ? await getCustomer(ticket.customerId) : null;
    const orders: Order[] = customer ? await listOrdersForCustomer(customer.id, 5) : [];
    const latestRun = await latestRunForTicket(ticket.id);
    return jsonOk({ ticket, customer, orders, latestRun, viewer: user });
  });
}
