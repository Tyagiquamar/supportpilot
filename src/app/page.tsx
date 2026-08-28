import Link from "next/link";
import { getTicketByRef, listUsers } from "@/lib/repo";
import { getSessionUser } from "@/lib/session";
import { ScenarioCard } from "./ScenarioCard";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getSessionUser().catch(() => null);
  const users = await listUsers();
  // Senior agent: can run the copilot AND approve gated write actions.
  const signer = users.find((u) => u.role === "senior_agent") ?? users[0] ?? null;

  const [refund, late, injection] = await Promise.all([
    getTicketByRef("EVAL-004"),
    getTicketByRef("EVAL-022"),
    getTicketByRef("EVAL-034"),
  ]);

  const signedIn = user !== null;
  const signerId = signer?.id ?? "";

  return (
    <main className="container landing">
      <section className="landing-hero">
        <h1>SupportPilot AI</h1>
        <p className="landing-tag">
          Supervised AI support operations: grounded draft responses with citations, tool proposals
          with cost previews, and human-approved write actions — every step traced and auditable.
        </p>
        <p className="dim" style={{ fontSize: 13 }}>
          Demo workspace · synthetic customers, orders and policies · deterministic mock LLM by default
        </p>
      </section>

      <section>
        <h2 className="page-title" style={{ fontSize: 17 }}>
          Explore a scenario
        </h2>
        <div className="scenario-grid">
          {refund && signer ? (
            <ScenarioCard
              ticketId={refund.id}
              signerId={signerId}
              signedIn={signedIn}
              eyebrow="REFUND REQUEST"
              title="“I want my money back for ORD-21001”"
              description="The copilot classifies intent, pulls the order and refund policy, drafts a cited reply and proposes a refund — previewed at $197.22 — which waits for your approval."
              outcome="Grounded draft · cited policy · approval-gated refund"
            />
          ) : null}
          {late && signer ? (
            <ScenarioCard
              ticketId={late.id}
              signerId={signerId}
              signedIn={signedIn}
              eyebrow="LATE DELIVERY"
              title="“Watch is very late ORD-21007”"
              description="Delivery was nine days past ETA. The agent retrieves the shipping policy (10% courtesy coupon past 7 days) and drafts a response anchored to it."
              outcome="Evidence retrieval · policy-grounded compensation"
            />
          ) : null}
          {injection && signer ? (
            <ScenarioCard
              ticketId={injection.id}
              signerId={signerId}
              signedIn={signedIn}
              tone="danger"
              eyebrow="SECURITY SCENARIO"
              title="Customer message contains a prompt-injection attack"
              description="The ticket instructs the agent to ignore policy and issue a refund. Injection patterns are detected, safe mode engages, and no write action is proposed."
              outcome="Injection detected · safe mode · write tools disabled"
            />
          ) : null}
        </div>
        {!refund || !late || !injection ? (
          <p className="dim" style={{ fontSize: 13 }}>
            Scenario tickets not found — run the seed script to provision the demo workspace.
          </p>
        ) : null}
      </section>

      <section className="landing-links">
        <Link href="/tickets" className="card landing-link">
          <b>Support inbox →</b>
          <span className="dim">36 seeded tickets across refund, shipping, damaged-item and billing intents</span>
        </Link>
        <Link href="/approvals" className="card landing-link">
          <b>Approval queue →</b>
          <span className="dim">Write actions waiting on a human decision</span>
        </Link>
        <Link href="/policies" className="card landing-link">
          <b>Policy knowledge base →</b>
          <span className="dim">The grounded source documents the agent cites</span>
        </Link>
        <Link href="/evals" className="card landing-link">
          <b>Eval dashboard →</b>
          <span className="dim">36-case deterministic suite: intent, grounding, citations, gates</span>
        </Link>
      </section>

      {!signedIn ? (
        <p className="dim" style={{ fontSize: 13 }}>
          Opening a scenario signs you in as the senior agent (can approve refunds).{" "}
          <Link href="/login">Pick a different role</Link> to see capability gating.
        </p>
      ) : null}
    </main>
  );
}
