import { redirect } from "next/navigation";
import { notFound } from "next/navigation";
import { getCustomer, getTicket, listOrdersForCustomer } from "@/lib/repo";
import { latestRunForTicket } from "@/lib/runs";
import { getSessionUser } from "@/lib/session";
import type { Order } from "@/lib/domain";
import { Workspace } from "@/components/workspace";

export const dynamic = "force-dynamic";

export default async function TicketPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser().catch(() => null);
  if (!user) redirect("/login");

  const { id } = await params;
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidRe.test(id)) notFound();

  const ticket = await getTicket(id);
  if (!ticket) notFound();

  const customer = ticket.customerId ? await getCustomer(ticket.customerId) : null;
  const orders: Order[] = customer ? await listOrdersForCustomer(customer.id, 5) : [];
  const latestRun = await latestRunForTicket(ticket.id);

  return (
    <main className="container">
      <Workspace
        ticket={ticket}
        customer={customer}
        orders={orders}
        initialRun={latestRun}
        viewer={user}
      />
    </main>
  );
}
