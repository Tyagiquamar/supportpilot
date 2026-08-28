"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface Props {
  ticketId: string;
  signerId: string;
  signedIn: boolean;
  eyebrow: string;
  title: string;
  description: string;
  outcome: string;
  tone?: "default" | "danger";
}

export function ScenarioCard({ ticketId, signerId, signedIn, eyebrow, title, description, outcome, tone }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function open(): Promise<void> {
    setBusy(true);
    try {
      if (!signedIn) {
        await fetch("/api/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ userId: signerId }),
        });
      }
      router.push(`/tickets/${ticketId}`);
      router.refresh();
    } catch {
      setBusy(false);
    }
  }

  return (
    <button className={`scenario-card ${tone === "danger" ? "danger" : ""}`} disabled={busy} onClick={() => void open()}>
      <span className="scenario-eyebrow">{eyebrow}</span>
      <span className="scenario-title">{title}</span>
      <span className="scenario-desc">{description}</span>
      <span className="scenario-outcome">{outcome}</span>
      <span className="scenario-cta">{busy ? "Opening…" : "Open scenario →"}</span>
    </button>
  );
}
