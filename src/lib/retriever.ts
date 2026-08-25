import { query } from "./db";
import { getSetting, saveSetting } from "./repo";
import { cosine, embed, EMBED_DIM } from "./llm/embed";
import type { PolicyChunk, ScoredPolicy } from "./domain";

const g = globalThis as unknown as { __spVecEnabled?: boolean | null };

async function detectVecEnabled(): Promise<boolean> {
  const stored = await getSetting<boolean>("vec_enabled");
  if (typeof stored === "boolean") return stored;
  let enabled = false;
  try {
    await query<{ ok: number }>(
      `SELECT 1 AS ok FROM information_schema.columns
       WHERE table_name = 'policies' AND column_name = 'embedding_vec' LIMIT 1`,
    );
    await query(`SELECT embedding_vec FROM policies LIMIT 1`);
    enabled = true;
  } catch {
    enabled = false;
  }
  await saveSetting("vec_enabled", enabled);
  return enabled;
}

export async function isVecEnabled(): Promise<boolean> {
  if (g.__spVecEnabled == null) {
    g.__spVecEnabled = await detectVecEnabled();
  }
  return g.__spVecEnabled;
}

function lexicalBoost(queryText: string, policy: PolicyChunk): number {
  const qTokens = new Set((queryText.toLowerCase().match(/[a-z0-9]+/g) ?? []) as string[]);
  if (qTokens.size === 0) return 0;
  const hayTokens = new Set(
    (
      `${policy.title} ${policy.body} ${policy.tags.join(" ")}`
        .toLowerCase()
        .match(/[a-z0-9]+/g) ?? []
    ) as string[],
  );
  let hits = 0;
  for (const t of qTokens) {
    if (hayTokens.has(t)) hits++;
  }
  return hits / qTokens.size;
}

export async function searchPolicies(
  queryText: string,
  k = 4,
): Promise<ScoredPolicy[]> {
  const qVec = embed(queryText);
  const useVec = await isVecEnabled();

  if (useVec) {
    try {
      const literal = `[${qVec.join(",")}]`;
      const rows = await query<Record<string, unknown>>(
        `SELECT id, code, doc, title, body, tags, updated_at,
                1 - (embedding_vec <=> $1::vector) AS sim
         FROM policies
         ORDER BY embedding_vec <=> $1::vector
         LIMIT $2`,
        [literal, Math.max(k * 3, 8)],
      );
      const scored = rows.map((r) => {
        const policy: PolicyChunk = {
          id: r.id as string,
          code: r.code as string,
          doc: r.doc as string,
          title: r.title as string,
          body: r.body as string,
          tags: (r.tags as string[] | null) ?? [],
          updatedAt: new Date(r.updated_at as Date).toISOString(),
        };
        const sim = Number(r.sim ?? 0);
        return { policy, similarity: Math.max(0, sim), via: "pgvector" as const };
      });
      return finalize(scored, queryText, k);
    } catch {
      g.__spVecEnabled = false;
      await saveSetting("vec_enabled", false);
    }
  }

  const all = await query<Record<string, unknown>>(
    `SELECT id, code, doc, title, body, tags, updated_at FROM policies`,
  );
  const scored = all.map((r) => {
    const policy: PolicyChunk = {
      id: r.id as string,
      code: r.code as string,
      doc: r.doc as string,
      title: r.title as string,
      body: r.body as string,
      tags: (r.tags as string[] | null) ?? [],
      updatedAt: new Date(r.updated_at as Date).toISOString(),
    };
    const pVec = embed(`${policy.title}\n${policy.body}\n${policy.tags.join(" ")}`);
    const similarity = cosine(qVec, pVec);
    return { policy, similarity, via: "js-fallback" as const };
  });
  return finalize(scored, queryText, k);
}

function finalize(
  entries: Array<{ policy: PolicyChunk; similarity: number; via: "pgvector" | "js-fallback" }>,
  queryText: string,
  k: number,
): ScoredPolicy[] {
  const blended = entries.map((e) => ({
    policy: e.policy,
    score: Number((0.75 * e.similarity + 0.25 * lexicalBoost(queryText, e.policy)).toFixed(4)),
    via: e.via,
  }));
  blended.sort((a, b) => b.score - a.score);
  return blended.slice(0, k);
}

export function vectorLiteral(vec: number[]): string {
  void EMBED_DIM;
  return `[${vec.join(",")}]`;
}
