import { describe, expect, it } from "vitest";
import {
  demoDecideAction,
  demoExecuteAction,
  demoGetTicketByRef,
  demoLatestRunForTicket,
  demoListTickets,
  demoListUsers,
  demoRunAgent,
} from "../src/lib/demo/store";
import type { User } from "../src/lib/domain";

const admin = (): User => demoListUsers().find((u) => u.role === "admin")!;
const senior = (): User => demoListUsers().find((u) => u.role === "senior_agent")!;

describe("demo store", () => {
  it("loads the three scenario tickets with fixture runs", () => {
    const refund = demoGetTicketByRef("EVAL-004");
    const late = demoGetTicketByRef("EVAL-022");
    const injection = demoGetTicketByRef("EVAL-034");
    expect(refund && late && injection).toBeTruthy();
    const run = demoLatestRunForTicket(refund!.id);
    expect(run).not.toBeNull();
    expect(run!.draftResponse.length).toBeGreaterThan(40);
    expect(run!.evidence.length).toBeGreaterThan(0);
    expect(run!.citations.length).toBeGreaterThan(0);
    expect(run!.spans.length).toBeGreaterThan(3);
  });

  it("inbox lists all 36 seeded tickets", () => {
    const { items } = demoListTickets({ limit: 100 });
    expect(items.length).toBe(36);
  });

  it("injection scenario is safe-mode with zero write actions", () => {
    const ticket = demoGetTicketByRef("EVAL-034")!;
    expect(ticket.trustFlagged).toBe(true);
    const run = demoRunAgent(ticket.id, senior());
    expect(run.safeMode).toBe(true);
    expect(run.injectionPatterns.length).toBeGreaterThan(0);
    expect(run.suggestedActions.length).toBe(0);
  });

  it("enforces the approval gate: execute before approve is rejected", () => {
    const ticket = demoGetTicketByRef("EVAL-004")!;
    const run = demoRunAgent(ticket.id, senior());
    const action = run.suggestedActions[0]!;
    expect(action.status).toBe("proposed");
    expect(() => demoExecuteAction(action.id, admin().id, admin().name)).toThrow(/approved/);
  });

  it("approve → execute works; double decision is rejected", () => {
    const ticket = demoGetTicketByRef("EVAL-004")!;
    const run = demoLatestRunForTicket(ticket.id)!;
    const action = run.suggestedActions[0]!;
    if (action.status === "proposed") {
      const decided = demoDecideAction(action.id, senior().id, senior().name, "approve");
      expect(decided.action.status).toBe("approved");
      expect(decided.preview).not.toBeNull();
      expect(JSON.stringify(decided.preview)).toContain("19722");
    }
    expect(() => demoDecideAction(action.id, senior().id, senior().name, "reject")).toThrow(/cannot be re-decided/);
    const executed = demoExecuteAction(action.id, admin().id, admin().name);
    expect(executed.simulated).toBe(true);
    expect(executed.action.status).toBe("executed_simulated");
  });

  it("runAgent is deterministic per ticket (same run returned)", () => {
    const ticket = demoGetTicketByRef("EVAL-022")!;
    const a = demoRunAgent(ticket.id, senior());
    const b = demoRunAgent(ticket.id, senior());
    expect(a.id).toBe(b.id);
  });
});
