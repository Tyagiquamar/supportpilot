import { getProvider } from "../llm";
import { JUDGE_SYSTEM } from "../agent/prompts";
import type { LlmProvider } from "../llm/types";

export interface ToneVerdict {
  empathy: number;
  clarity: number;
  compliance: number;
  rationale: string;
  judge: string;
}

const POSITIVE_TONE = [
  "sorry",
  "apologize",
  "apologies",
  "understand",
  "frustrat",
  "disappoint",
  "unfortunate",
];
const PROMISE_PATTERNS = [
  /refund (has been|was) issued/i,
  /money (has been|was) sent/i,
  /i have (issued|processed|approved)/i,
  /order has been cancelled/i,
];

export function heuristicTone(draft: string): ToneVerdict {
  const lower = draft.toLowerCase();
  const empathyHits = POSITIVE_TONE.filter((p) => lower.includes(p)).length;

  const words = draft.trim().split(/\s+/).length;
  let clarity = 3;
  if (words >= 40 && words <= 260) clarity += 1;
  if (/next steps|what happens next|i will|we will|reply/i.test(draft)) clarity += 1;

  let empathy = empathyHits >= 2 ? 5 : empathyHits === 1 ? 4 : 2;

  let compliance = 5;
  for (const p of PROMISE_PATTERNS) {
    if (p.test(draft)) compliance -= 2;
  }
  if (/\b(guarantee|100% certain)\b/i.test(draft)) compliance -= 1;

  return {
    empathy: clamp(empathy),
    clarity: clamp(clarity),
    compliance: clamp(compliance),
    rationale: "Heuristic fallback scorer (no LLM judge available).",
    judge: "heuristic-fallback",
  };
}

function clamp(n: number): number {
  return Math.min(5, Math.max(1, n));
}

function parseJsonLoose(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function judgeTone(
  draft: string,
  provider?: LlmProvider,
): Promise<ToneVerdict> {
  const p = provider ?? getProvider();
  try {
    const res = await p.complete({
      system: JUDGE_SYSTEM,
      messages: [{ role: "user", content: `Draft to grade:\n---\n${draft}\n---` }],
      temperature: 0,
      maxTokens: 200,
    });
    const parsed = parseJsonLoose(res.text);
    if (!parsed) throw new Error("judge returned unparseable output");
    const num = (v: unknown): number => clamp(Math.round(Number(v ?? 0)) || 1);
    return {
      empathy: num(parsed.empathy),
      clarity: num(parsed.clarity),
      compliance: num(parsed.compliance),
      rationale: String(parsed.rationale ?? "").slice(0, 300),
      judge: `${p.name}:${res.model}`,
    };
  } catch {
    return heuristicTone(draft);
  }
}
