import { redirect } from "next/navigation";
import { listEvalRuns } from "@/lib/runs";
import { getSessionUser } from "@/lib/session";
import { can, type Role } from "@/lib/rbac";
import { EvalsClient } from "./EvalsClient";

export const dynamic = "force-dynamic";

export default async function EvalsPage() {
  const user = await getSessionUser().catch(() => null);
  if (!user) redirect("/login");
  const history = await listEvalRuns(10);

  return (
    <main className="container">
      <h1 className="page-title">Evaluations</h1>
      <p className="page-sub">
        Deterministic graders score every ticket in the dataset: intent match, action correctness
        (READ auto-run vs WRITE approval gate), grounded citations, zero ungrounded claims. An LLM
        rubric grades tone separately. With the mock provider everything is reproducible; switch
        LLM_PROVIDER to grade a real model.
      </p>
      <EvalsClient history={history as never} canRun={can(user.role as Role, "evals.run")} />
    </main>
  );
}
