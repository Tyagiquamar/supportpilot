/**
 * Deterministic demo store for SupportPilot's public demo mode.
 *
 * Serves the same shapes as repo.ts/runs.ts from fixtures captured by
 * scripts/capture-demo-fixtures.ts (real orchestrator output, mock LLM).
 * Human decisions (approve/reject/execute/finalize/feedback) mutate an
 * in-memory store with the same state machine as Postgres runs.ts —
 * including double-decision rejection. State resets on server restart;
 * nothing here touches real systems.
 */
import type {
  Customer,
  Order,
  PolicyChunk,
  RunResult,
  SuggestedAction,
  Ticket,
  TicketStatus,
  User,
} from "../domain";
import { conflict, notFound } from "../errors";
import type { DecisionResult } from "../runs";
import rawFixtures from "./fixtures.json";

interface ScenarioFixture {
  ticket: Ticket;
  customer: Customer | null;
  orders: Order[];
  run: RunResult;
}

interface DemoFixtures {
  generatedAt: string;
  users: User[];
  tickets: Array<Ticket & { customerName?: string }>;
  policies: PolicyChunk[];
  evals: Array<Record<string, unknown>>;
  scenarios: Record<string, ScenarioFixture>;
  previews: Record<string, Record<string, unknown>>;
}

const FX = rawFixtures as unknown as DemoFixtures;

interface DemoState {
  runs: Map<string, RunResult>;
  latestByTicket: Map<string, string>;
  ticketStatus: Map<string, TicketStatus>;
  audit: Array<Record<string, unknown>>;
  feedback: Array<Record<string, unknown>>;
  startedAt: string;
}

// Survive Next.js dev HMR / module reloads.
const globalKey = "__supportpilot_demo_state__";

function freshState(): DemoState {
  const state: DemoState = {
    runs: new Map(),
    latestByTicket: new Map(),
    ticketStatus: new Map(),
    audit: [],
    feedback: [],
    startedAt: new Date().toISOString(),
  };
  for (const scenario of Object.values(FX.scenarios)) {
    const run = structuredClone(scenario.run);
    state.runs.set(run.id, run);
    state.latestByTicket.set(scenario.ticket.id, run.id);
  }
  pushAudit(state, "system", "demo", "demo.seeded", "demo_workspace", NIL, {
    scenarios: Object.keys(FX.scenarios),
  });
  return state;
}

const NIL = "00000000-0000-0000-0000-000000000000";

function state(): DemoState {
  const g = globalThis as unknown as Record<string, DemoState | undefined>;
  if (!g[globalKey]) g[globalKey] = freshState();
  return g[globalKey]!;
}

function pushAudit(
  s: DemoState,
  actorId: string,
  actorName: string,
  action: string,
  entity: string,
  entityId: string,
  meta: Record<string, unknown>,
): void {
  s.audit.unshift({
    id: crypto.randomUUID(),
    actor_id: actorId,
    actor_name: actorName,
    entity,
    entity_id: entityId,
    action,
    meta,
    created_at: new Date().toISOString(),
  });
  if (s.audit.length > 300) s.audit.length = 300;
}

// ---------- read side (mirrors repo.ts) ----------

export function demoListUsers(): User[] {
  return FX.users;
}

export function demoGetUser(id: string): User | null {
  return FX.users.find((u) => u.id === id) ?? null;
}

export function demoGetTicket(id: string): Ticket | null {
  return FX.tickets.find((t) => t.id === id) ?? null;
}

export function demoGetTicketByRef(ref: string): Ticket | null {
  return FX.tickets.find((t) => t.ref === ref) ?? null;
}

export function demoListTickets(opts: { limit?: number }): { items: Array<Ticket & { customerName?: string }> } {
  const s = state();
  const items = FX.tickets.map((t) => ({ ...t, status: s.ticketStatus.get(t.id) ?? t.status }));
  return { items: items.slice(0, opts.limit ?? 50) };
}

export function demoGetCustomer(id: string): Customer | null {
  for (const sc of Object.values(FX.scenarios)) {
    if (sc.customer?.id === id) return sc.customer;
  }
  return null;
}

export function demoListOrdersForCustomer(customerId: string, limit = 5): Order[] {
  for (const sc of Object.values(FX.scenarios)) {
    if (sc.customer?.id === customerId) return sc.orders.slice(0, limit);
  }
  return [];
}

export function demoListPolicies(): PolicyChunk[] {
  return FX.policies;
}

export function demoListEvalRuns(limit = 10): Array<Record<string, unknown>> {
  return FX.evals.slice(0, limit);
}

// ---------- runs (mirrors runs.ts) ----------

export function demoLatestRunForTicket(ticketId: string): RunResult | null {
  const s = state();
  const runId = s.latestByTicket.get(ticketId);
  return runId ? (s.runs.get(runId) ?? null) : null;
}

export function demoGetRunComposite(runId: string): RunResult | null {
  return state().runs.get(runId) ?? null;
}

/** "Run" the agent: returns the deterministic fixture run for the ticket. */
export function demoRunAgent(ticketId: string, actor: User): RunResult {
  const s = state();
  const scenario = Object.values(FX.scenarios).find((sc) => sc.ticket.id === ticketId);
  if (!scenario) {
    throw notFound("Demo mode ships three scenario tickets (refund, late delivery, injection).");
  }
  const existing = demoLatestRunForTicket(ticketId);
  if (existing) return existing;
  const run = structuredClone(scenario.run);
  run.id = crypto.randomUUID();
  s.runs.set(run.id, run);
  s.latestByTicket.set(ticketId, run.id);
  pushAudit(s, actor.id, actor.name, "agent.run", "agent_run", run.id, { ticket: scenario.ticket.ref });
  return run;
}

function findAction(s: DemoState, actionId: string): { run: RunResult; action: SuggestedAction } | null {
  for (const run of s.runs.values()) {
    const action = run.suggestedActions.find((a) => a.id === actionId);
    if (action) return { run, action };
  }
  return null;
}

export function demoDecideAction(
  actionId: string,
  actorId: string,
  actorName: string,
  decision: "approve" | "reject",
): DecisionResult {
  const s = state();
  const found = findAction(s, actionId);
  if (!found) throw notFound("Action not found");
  const { action } = found;
  if (action.status !== "proposed") {
    throw conflict(`Action is already '${action.status}' and cannot be re-decided`);
  }
  action.status = decision === "approve" ? "approved" : "rejected";
  action.decidedBy = actorId;
  action.decidedByName = actorName;
  action.decidedAt = new Date().toISOString();
  const preview = decision === "approve" ? (FX.previews[actionId] ?? null) : null;
  pushAudit(s, actorId, actorName, decision === "approve" ? "approve" : "reject", "suggested_action", actionId, {
    tool: action.tool,
    params: action.params,
  });
  return { action, preview };
}

export function demoExecuteAction(
  actionId: string,
  actorId: string,
  actorName: string,
): DecisionResult & { simulated: boolean } {
  const s = state();
  const found = findAction(s, actionId);
  if (!found) throw notFound("Action not found");
  const { action } = found;
  if (action.status !== "approved") {
    throw conflict(
      `Only approved actions can be executed (current status: '${action.status}'). Approval by a human is required first.`,
    );
  }
  const executedResult = {
    simulated: true,
    note: "Demo build: no financial rails are connected. This records the human-approved decision; no refund was issued and no order was mutated.",
    preview: FX.previews[actionId] ?? null,
    executedAt: new Date().toISOString(),
  };
  action.status = "executed_simulated";
  action.executedResult = executedResult;
  pushAudit(s, actorId, actorName, "execute_simulated", "suggested_action", actionId, { tool: action.tool });
  return { action, preview: (FX.previews[actionId] ?? null) as Record<string, unknown> | null, simulated: true };
}

export function demoListPendingActions(): Array<SuggestedAction & { ticketRef: string; ticketSubject: string }> {
  const s = state();
  const out: Array<SuggestedAction & { ticketRef: string; ticketSubject: string }> = [];
  for (const run of s.runs.values()) {
    const ticket = FX.tickets.find((t) => t.id === run.ticketId);
    for (const action of run.suggestedActions) {
      out.push({ ...action, ticketRef: ticket?.ref ?? "?", ticketSubject: ticket?.subject ?? "?" });
    }
  }
  out.sort((a, b) => (a.status === "proposed" ? 0 : 1) - (b.status === "proposed" ? 0 : 1));
  return out;
}

export function demoFinalizeRun(runId: string, response: string, actor: User, closeTicket: boolean): void {
  const s = state();
  const run = s.runs.get(runId);
  if (!run) throw notFound("Run not found");
  if (closeTicket) s.ticketStatus.set(run.ticketId, "closed");
  pushAudit(s, actor.id, actor.name, "finalize", "agent_run", runId, { closeTicket, responseLength: response.length });
}

export function demoSaveFeedback(input: { runId: string; rating: "up" | "down"; reasons: string[]; note: string; userId: string }): void {
  const s = state();
  if (!s.runs.get(input.runId)) throw notFound("Run not found");
  s.feedback.push({ ...input, created_at: new Date().toISOString() });
}

export function demoListAuditEvents(limit = 50): Array<Record<string, unknown>> {
  return state().audit.slice(0, limit);
}
