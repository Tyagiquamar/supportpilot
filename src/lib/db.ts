import { Pool } from "pg";
import { getConfig } from "./config";

function createPool(): Pool {
  const cfg = getConfig();
  return new Pool({
    connectionString: cfg.DATABASE_URL,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
  });
}

const g = globalThis as unknown as { __spPool?: Pool };

export function getPool(): Pool {
  if (!g.__spPool) {
    g.__spPool = createPool();
  }
  return g.__spPool;
}

export async function query<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await getPool().query(sql, params as never[]);
  return res.rows as T[];
}

export async function queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}
