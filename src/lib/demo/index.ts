/**
 * Demo mode seam. When DEMO_MODE=1 (server) / NEXT_PUBLIC_DEMO=1 (client
 * label), the app serves a deterministic, browser-safe dataset from
 * src/lib/demo/fixtures.json with an in-memory state store — no Postgres,
 * no LLM keys. Clearly labeled in the UI; the real stack is unchanged.
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "1";
}
