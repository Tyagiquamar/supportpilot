import { query } from "@/lib/db";
import { getConfig } from "@/lib/config";
import { getProvider } from "@/lib/llm";
import { isVecEnabled } from "@/lib/retriever";
import { isDemoMode } from "@/lib/demo";
import { handleRoute, jsonOk } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  return handleRoute(req, async () => {
    if (isDemoMode()) {
      return jsonOk({ ok: true, db: false, demo: true, provider: "mock-fixtures", pgvector: false, realExecutionEnabled: false });
    }
    let db = false;
    try {
      await query(`SELECT 1`);
      db = true;
    } catch {
      db = false;
    }
    const cfg = getConfig();
    let vec = false;
    try {
      vec = await isVecEnabled();
    } catch {
      vec = false;
    }
    return jsonOk({
      ok: db,
      db,
      provider: getProvider().name,
      pgvector: vec,
      realExecutionEnabled: cfg.ALLOW_REAL_EXECUTION,
    });
  });
}
