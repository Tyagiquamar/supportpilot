import type { UnsupportedClaim } from "../domain";

const MONTHS: Record<string, string> = {
  january: "01",
  jan: "01",
  february: "02",
  feb: "02",
  march: "03",
  mar: "03",
  april: "04",
  apr: "04",
  may: "05",
  june: "06",
  jun: "06",
  july: "07",
  jul: "07",
  august: "08",
  aug: "08",
  september: "09",
  sep: "09",
  sept: "09",
  october: "10",
  oct: "10",
  november: "11",
  nov: "11",
  december: "12",
  dec: "12",
};

function parseAmount(token: string): number | null {
  const n = Number(token.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function amountsIn(text: string): number[] {
  const out: number[] = [];
  const re = /\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const v = parseAmount(m[1] ?? "");
    if (v != null) out.push(v);
  }
  return out;
}

function isoDatesIn(text: string): Set<string> {
  const set = new Set<string>();
  const re = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    set.add(`${m[1]}-${m[2]}-${m[3]}`);
    set.add(`${m[2]}-${m[3]}`);
  }
  // month-name dates: "August 12" / "Aug 12, 2025" / "12 August"
  const mn = /\b([A-Za-z]+)\s+(\d{1,2})(?:,?\s*(\d{4}))?\b|\b(\d{1,2})\s+([A-Za-z]+)\b/g;
  while ((m = mn.exec(text)) !== null) {
    if (m[1] && m[2]) {
      const mm = MONTHS[m[1].toLowerCase()];
      if (mm) set.add(`${mm}-${m[2].padStart(2, "0")}`);
    } else if (m[4] && m[5]) {
      const mm = MONTHS[m[5].toLowerCase()];
      if (mm) set.add(`${mm}-${m[4].padStart(2, "0")}`);
    }
  }
  return set;
}

function numbersWithUnitIn(text: string, unitPattern: string): Array<{ n: number; lo: number; hi: number }> {
  const out: Array<{ n: number; lo: number; hi: number }> = [];
  let m: RegExpExecArray | null;
  const single = new RegExp(`\\b(\\d+)\\s*(?:${unitPattern})`, "gi");
  while ((m = single.exec(text)) !== null) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) out.push({ n, lo: n, hi: n });
  }
  const range = new RegExp(`\\b(\\d+)\\s*[-\\u2013]\\s*(\\d+)\\s*(?:${unitPattern})`, "gi");
  while ((m = range.exec(text)) !== null) {
    const lo = Number(m[1]);
    const hi = Number(m[2]);
    if (Number.isFinite(lo) && Number.isFinite(hi)) out.push({ n: lo, lo, hi });
  }
  return out;
}

function codesIn(text: string): Set<string> {
  const set = new Set<string>();
  const re = /\b[A-Z]{2,6}-[A-Z0-9]{2,10}\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) set.add(m[0]);
  return set;
}

/**
 * Detects claims in the draft that are not grounded in the supplied evidence text.
 * Conservative: flags numbers/dates/codes that cannot be traced to evidence.
 */
export function findUnsupportedClaims(
  draft: string,
  evidenceText: string,
): UnsupportedClaim[] {
  const evAmounts = amountsIn(evidenceText);
  const evDates = isoDatesIn(evidenceText);
  const evCodes = codesIn(evidenceText);
  const evDays = numbersWithUnitIn(evidenceText, "business\\s+days|days");
  const evHours = numbersWithUnitIn(evidenceText, "hours");

  const unsupported: UnsupportedClaim[] = [];
  const seen = new Set<string>();

  const push = (claim: string, sentence: string, kind: UnsupportedClaim["kind"]): void => {
    const key = `${kind}:${claim}`;
    if (!seen.has(key)) {
      seen.add(key);
      unsupported.push({ claim, sentence: sentence.trim().slice(0, 240), kind });
    }
  };

  const sentences = draft.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 0);

  for (const s of sentences) {
    for (const m of s.matchAll(/\$\s?(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\b/g)) {
      const v = parseAmount(m[1] ?? "");
      if (v == null) continue;
      const ok = evAmounts.some((e) => Math.abs(e - v) < 0.005);
      if (!ok) push(m[0], s, "amount");
    }
    for (const m of s.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)) {
      if (!evDates.has(m[1]!)) push(m[1]!, s, "date");
    }
    for (const m of s.matchAll(/\b([A-Za-z]+)\s+(\d{1,2})(?:,?\s*(\d{4}))?\b/g)) {
      const mm = MONTHS[(m[1] ?? "").toLowerCase()];
      if (!mm) continue;
      const md = `${mm}-${(m[2] ?? "").padStart(2, "0")}`;
      if (!evDates.has(md)) push(m[0] ?? "", s, "date");
    }
    for (const m of s.matchAll(/\bwithin\s+(\d+)\s*(business\s+)?days\b/gi)) {
      const n = Number(m[1]);
      const ok =
        evDays.some((e) => n >= e.lo && n <= e.hi) ||
        evidenceText.includes(String(n));
      if (!ok) push(m[0] ?? "", s, "duration");
    }
    for (const m of s.matchAll(/\bwithin\s+(\d+)\s*hours\b/gi)) {
      const n = Number(m[1]);
      const ok =
        evHours.some((e) => n >= e.lo && n <= e.hi) ||
        evidenceText.includes(String(n));
      if (!ok) push(m[0] ?? "", s, "duration");
    }
    for (const m of s.matchAll(/\b[A-Z]{2,6}-[A-Z0-9]{2,10}\b/g)) {
      const code = m[0];
      if (!evCodes.has(code)) push(code, s, "code");
    }
  }

  return unsupported;
}
