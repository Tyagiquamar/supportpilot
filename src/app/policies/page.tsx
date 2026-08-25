import { redirect } from "next/navigation";
import { listPolicies } from "@/lib/repo";
import { getSessionUser } from "@/lib/session";
import { isVecEnabled } from "@/lib/retriever";
import { PoliciesClient } from "./PoliciesClient";

export const dynamic = "force-dynamic";

export default async function PoliciesPage() {
  const user = await getSessionUser().catch(() => null);
  if (!user) redirect("/login");
  const policies = await listPolicies();
  let vec = false;
  try {
    vec = await isVecEnabled();
  } catch {
    vec = false;
  }

  return (
    <main className="container">
      <h1 className="page-title">Policy library</h1>
      <p className="page-sub">
        {policies.length} policy chunks · retrieval via{" "}
        {vec ? "pgvector (pg17) with lexical blend" : "in-process embeddings fallback"}. The agent
        cites these documents as [POL:code] and graders check that citations are real.
      </p>
      <div className="card mb16">
        <PoliciesClient />
      </div>
    </main>
  );
}
