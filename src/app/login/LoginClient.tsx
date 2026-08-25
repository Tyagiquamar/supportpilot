"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { User } from "@/lib/domain";
import { roleLabel, type Role } from "@/lib/rbac";

export default function LoginClient({ users }: { users: User[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function signIn(userId: string): Promise<void> {
    setBusy(userId);
    await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ userId }),
    });
    router.push("/tickets");
    router.refresh();
  }

  return (
    <div className="login-card card">
      <h3>Demo sign-in</h3>
      <p className="muted" style={{ marginTop: 0 }}>
        Pick a seeded team member. Capabilities differ per role - approvals require a senior agent or
        admin.
      </p>
      {users.map((u) => (
        <div key={u.id} className="user-row">
          <div>
            <div>{u.name}</div>
            <div className="dim" style={{ fontSize: 12 }}>
              {u.email}
            </div>
          </div>
          <span className="role-pill">{roleLabel(u.role as Role)}</span>
          <button className="btn primary sm" disabled={busy !== null} onClick={() => void signIn(u.id)}>
            {busy === u.id ? "..." : "Sign in"}
          </button>
        </div>
      ))}
    </div>
  );
}
