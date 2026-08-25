import { redirect } from "next/navigation";
import { listPendingActions } from "@/lib/runs";
import { getSessionUser } from "@/lib/session";
import { ApprovalsClient } from "./ApprovalsClient";

export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const user = await getSessionUser().catch(() => null);
  if (!user) redirect("/login");
  const rows = await listPendingActions();

  return (
    <main className="container">
      <h1 className="page-title">Action approvals</h1>
      <p className="page-sub">
        Every WRITE-tier action proposed by the agent lands here first. Nothing financial executes
        without an explicit human decision — and in this demo build, execution itself is simulated.
      </p>
      <ApprovalsClient rows={rows} role={user.role as typeof user.role} />
    </main>
  );
}
