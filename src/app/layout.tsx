import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getSessionUser } from "@/lib/session";
import { isDemoMode } from "@/lib/demo";
import { roleLabel, type Role } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "SupportPilot AI",
  description: "AI-assisted customer support operations with human-approved actions",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser().catch(() => null);
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <Link href="/" className="logo">
            <span className="bolt" /> SupportPilot
          </Link>
          <nav className="topnav">
            <Link href="/tickets">Inbox</Link>
            <Link href="/approvals">Approvals</Link>
            <Link href="/policies">Policies</Link>
            <Link href="/evals">Evaluations</Link>
          </nav>
          {isDemoMode() ? <span className="chip demo-badge">DEMO · synthetic data · no backend</span> : null}
          <div className="top-right">
            {user ? (
              <>
                <span>{user.name}</span>
                <span className="role-pill">{roleLabel(user.role as Role)}</span>
              </>
            ) : (
              <Link href="/login">Sign in</Link>
            )}
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
