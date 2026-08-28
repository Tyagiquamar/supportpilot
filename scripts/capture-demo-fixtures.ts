/**
 * Captures deterministic demo fixtures from the REAL stack: runs the actual
 * orchestrator (mock LLM provider) against the seeded local database and
 * writes the results to src/lib/demo/fixtures.json. Re-run whenever seed data
 * or the agent changes. Requires: db:up + db:init.
 */
import fs from "node:fs";
import path from "node:path";
import { runAgent } from "../src/lib/agent/orchestrator";
import { runTool } from "../src/lib/tools/registry";
import {
  getCustomer,
  getTicketByRef,
  listOrdersForCustomer,
  listPolicies,
  listTickets,
  listUsers,
} from "../src/lib/repo";
import { listEvalRuns } from "../src/lib/runs";

const SCENARIOS = ["EVAL-004", "EVAL-022", "EVAL-034"];

async function main(): Promise<void> {
  const users = await listUsers();
  const admin = users.find((u) => u.role === "admin") ?? users[0]!;
  const { items: tickets } = await listTickets({ limit: 100 });
  const policies = await listPolicies();
  const evals = await listEvalRuns(10);

  const scenarios: Record<string, unknown> = {};
  const previews: Record<string, unknown> = {};
  for (const ref of SCENARIOS) {
    const ticket = await getTicketByRef(ref);
    if (!ticket) throw new Error(`ticket ${ref} missing — run npm run db:init first`);
    const customer = ticket.customerId ? await getCustomer(ticket.customerId) : null;
    const orders = customer ? await listOrdersForCustomer(customer.id, 5) : [];
    const run = await runAgent({ ticketId: ticket.id, actorId: admin.id });
    scenarios[ref] = { ticket, customer, orders, run };
    // Pre-compute what a human approval would preview (same tool the server runs).
    for (const action of run.suggestedActions) {
      const toolResult = await runTool(action.tool as "refund_preview", action.params, {
        via: "human_approval",
        actorId: admin.id,
      });
      previews[action.id] = toolResult.output;
    }
    console.log(`captured ${ref}: intent=${run.intent} actions=${run.suggestedActions.length} spans=${run.spans.length}`);
  }

  const fixtures = {
    generatedAt: new Date().toISOString(),
    note: "Captured from the real orchestrator with LLM_PROVIDER=mock. Regenerate with scripts/capture-demo-fixtures.ts.",
    users,
    tickets,
    policies,
    evals,
    scenarios,
    previews,
  };
  const out = path.join(process.cwd(), "src", "lib", "demo", "fixtures.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(fixtures, null, 2));
  console.log(`wrote ${out}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
