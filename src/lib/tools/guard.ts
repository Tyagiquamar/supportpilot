import type { ToolKind, ToolName } from "../domain";

export interface ToolContext {
  /** how this invocation was authorized */
  via: "agent_auto" | "human_approval";
  actorId: string;
}

export class GuardError extends Error {
  readonly code = "GUARD_WRITE_TOOL_BLOCKED";
  constructor(message: string) {
    super(message);
    this.name = "GuardError";
  }
}

export const WRITE_TOOLS: ReadonlySet<string> = new Set(["refund_preview", "cancel_order_preview"]);

/**
 * READ tools may auto-run inside the agent loop.
 * WRITE-tier tools may only be invoked through an explicit human approval decision.
 */
export function assertAutoRunAllowed(tool: ToolName, kind: ToolKind): void {
  if (kind === "write") {
    throw new GuardError(
      `Tool '${tool}' is a WRITE action and requires explicit human approval; auto-run blocked`,
    );
  }
}

export function assertApprovalInvocation(tool: ToolName, kind: ToolKind): void {
  if (!WRITE_TOOLS.has(tool)) {
    throw new GuardError(
      `Tool '${tool}' is not an approval-gated tool (kind=${kind}); approval flow does not apply`,
    );
  }
}
