const FNV_OFFSET = 0x811c9dc5;

function fnv1a(str: string): number {
  let h = FNV_OFFSET >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

const SYNONYMS: Record<string, string[]> = {
  refund: ["return", "money", "back", "reimburse"],
  return: ["refund", "send back"],
  cancel: ["cancellation", "stop order", "abort"],
  late: ["delay", "delayed", "delaying"],
  delay: ["late", "delayed", "waiting"],
  lost: ["missing", "never arrived", "nowhere"],
  broken: ["damaged", "defective", "cracked", "smashed"],
  damaged: ["broken", "defective", "smashed"],
  wrong: ["incorrect", "mistake", "different item"],
  duplicate: ["charged twice", "double charge", "twice"],
  charge: ["chargeback", "billing", "payment"],
  warranty: ["guarantee", "defect", "repair"],
  exchange: ["swap", "replace", "replacement"],
  stock: ["inventory", "available", "availability", "restock"],
  address: ["shipping address", "deliver to", "change address"],
};

export const EMBED_DIM = 256;

/** Deterministic hashing-trick embedding with light synonym expansion. */
export function embed(text: string): number[] {
  const vec = new Array<number>(EMBED_DIM).fill(0);
  const raw = (text.toLowerCase().match(/[a-z0-9]+/g) ?? []) as string[];
  const tokens: string[] = [];
  for (const t of raw) {
    tokens.push(t);
    const extra = SYNONYMS[t];
    if (extra) {
      for (const e of extra) {
        for (const part of e.split(" ")) tokens.push(part);
      }
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    addTerm(vec, tok, 1);
    if (i + 1 < tokens.length) {
      addTerm(vec, `${tok}_${tokens[i + 1]}`, 0.5);
    }
  }
  let norm = 0;
  for (const v of vec) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return vec.map((v) => v / norm);
}

function addTerm(vec: number[], term: string, weight: number): void {
  const idx = fnv1a(term) % EMBED_DIM;
  const sign = fnv1a(`${term}#s`) % 2 === 0 ? 1 : -1;
  vec[idx] = vec[idx]! + weight * sign;
}

export function cosine(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
