import Link from "next/link";
import { redirect } from "next/navigation";
import { listTickets } from "@/lib/repo";
import { getSessionUser } from "@/lib/session";
import { formatCents } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function TicketsPage() {
  const user = await getSessionUser().catch(() => null);
  if (!user) redirect("/login");

  const { items } = await listTickets({ limit: 50 });

  return (
    <main className="container">
      <h1 className="page-title">Support Inbox</h1>
      <p className="page-sub">
        {items.length} tickets · open a ticket to run the AI copilot, review its trace and approve
        suggested actions.
      </p>
      <div className="card">
        <table className="data">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Subject</th>
              <th>Customer</th>
              <th>Channel</th>
              <th>Priority</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id}>
                <td className="mono">{t.ref}</td>
                <td>
                  {t.trustFlagged ? <span className="chip bad" style={{ marginRight: 8 }}>injection</span> : null}
                  {t.subject}
                </td>
                <td>{t.customerName ?? "-"}</td>
                <td className="mono">{t.channel}</td>
                <td>
                  <span className={`chip ${t.priority === "high" ? "warn" : ""}`}>{t.priority}</span>
                </td>
                <td>
                  <span className="chip">{t.status}</span>
                </td>
                <td>
                  <Link href={`/tickets/${t.id}`}>Open →</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dim" style={{ fontSize: 12 }}>
        Demo data note: order amounts use integer cents internally (e.g. {formatCents(19722)}).
      </p>
    </main>
  );
}
