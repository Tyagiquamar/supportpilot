"use client";

import { useState } from "react";
import type { TraceSpan } from "@/lib/domain";

const KIND_COLORS: Record<string, string> = {
  classify: "#bc8cff",
  tool: "#58a6ff",
  retrieve: "#39c5cf",
  draft: "#7ee787",
  score: "#d29922",
  guard: "#f85149",
};

export function Trace({ spans }: { spans: TraceSpan[] }) {
  const [open, setOpen] = useState<Set<number>>(new Set());

  function toggle(seq: number): void {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return next;
    });
  }

  return (
    <div className="trace">
      {spans.map((s) => (
        <div key={s.seq} className={`trace-step kind-${s.kind}`}>
          <div className="trace-head" onClick={() => toggle(s.seq)}>
            <span style={{ color: KIND_COLORS[s.kind] ?? "var(--muted)" }}>●</span>
            <span className="trace-name">{s.name}</span>
            <span className="chip" style={{ fontSize: 10 }}>
              {s.kind}
            </span>
            <span className="trace-meta">
              {s.latencyMs}ms{s.tokensIn > 0 ? ` · ${s.tokensIn}→${s.tokensOut} tok` : ""}
              {s.costMicroUsd > 0 ? ` · ${(s.costMicroUsd / 1_000_000).toFixed(6)}$` : ""}
            </span>
          </div>
          {open.has(s.seq) ? (
            <div className="trace-body">
              <pre>{JSON.stringify({ input: s.input, output: s.output }, null, 2)}</pre>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}
