"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface PolicyHit {
  policy: { code: string; title: string; body: string; tags: string[] };
  score: number | null;
}

export function PoliciesClient() {
  const router = useRouter();
  void router;
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PolicyHit[] | null>(null);
  const [via, setVia] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function search(): Promise<void> {
    setBusy(true);
    try {
      const res = await fetch(`/api/policies?q=${encodeURIComponent(q)}`);
      const body = (await res.json()) as { results: PolicyHit[]; via: string | null };
      setHits(body.results);
      setVia(body.via);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="row mb16">
        <input
          className="draft-editor"
          style={{ minHeight: 0, height: 38, flex: 1 }}
          placeholder='e.g. "refund window", "cancel after shipment", "duplicate charge"…'
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void search();
          }}
        />
        <button className="btn primary" disabled={busy} onClick={() => void search()}>
          {busy ? "Searching…" : "Search"}
        </button>
        {via ? <span className="chip accent">retrieval: {via}</span> : null}
      </div>

      <div>
        {(hits ?? []).map((h) => (
          <div key={h.policy.code} className="evidence-item">
            <div className="ev-head">
              <b className="mono">{h.policy.code}</b>
              <span>{h.policy.title}</span>
              {h.score != null ? (
                <span className="chip accent" style={{ marginLeft: "auto" }}>
                  score {h.score.toFixed(3)}
                </span>
              ) : null}
            </div>
            <div className="snippet">{h.policy.body}</div>
            <div className="row mt8">
              {h.policy.tags.map((t) => (
                <span key={t} className="chip" style={{ fontSize: 10 }}>
                  {t}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
