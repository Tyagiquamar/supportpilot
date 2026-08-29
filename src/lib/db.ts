import { Pool } from "pg";
import { getConfig } from "./config";

function createPool(): Pool {
  const cfg = getConfig();
  // Hosted Postgres providers (Aiven et al.) use provider CA certs that fail
  // default chain verification; honor sslmode=require but skip chain pinning.
  const needsSsl = /[?&]sslmode=(require|verify-ca|verify-full)/.test(cfg.DATABASE_URL);
  const connectionString = cfg.DATABASE_URL.replace(/[?&]sslmode=[^&]*/g, "").replace(/\?$/, "");
  return new Pool({
    connectionString,
    ssl: needsSsl ? { rejectUnauthorized: false } : undefined,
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
