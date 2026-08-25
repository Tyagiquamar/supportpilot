export const CAPABILITIES = [
  "ticket.read",
  "ticket.reply",
  "ai.draft.run",
  "action.approve",
  "action.reject",
  "action.execute",
  "evals.run",
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export const ROLES = ["agent", "senior_agent", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_CAPABILITIES: Record<Role, readonly Capability[]> = {
  agent: ["ticket.read", "ticket.reply", "ai.draft.run", "action.reject"],
  senior_agent: [
    "ticket.read",
    "ticket.reply",
    "ai.draft.run",
    "action.reject",
    "action.approve",
  ],
  admin: [
    "ticket.read",
    "ticket.reply",
    "ai.draft.run",
    "action.reject",
    "action.approve",
    "action.execute",
    "evals.run",
  ],
};

export function can(role: Role, cap: Capability): boolean {
  return ROLE_CAPABILITIES[role].includes(cap);
}

export function assertCan(role: Role, cap: Capability): void {
  if (!can(role, cap)) {
    const err = new Error(
      `Role '${role}' lacks capability '${cap}'`,
    ) as Error & { status?: number; code?: string };
    err.status = 403;
    err.code = "FORBIDDEN";
    throw err;
  }
}

export function roleLabel(role: Role): string {
  switch (role) {
    case "agent":
      return "Agent";
    case "senior_agent":
      return "Senior Agent";
    case "admin":
      return "Admin";
  }
}
