import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

function loadDotEnv(): void {
  const candidates = [".env.local", ".env"];
  for (const f of candidates) {
    try {
      const full = path.join(process.cwd(), f);
      if (!fs.existsSync(full)) continue;
      const text = fs.readFileSync(full, "utf8");
      for (const line of text.split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (!m) continue;
        const key = m[1]!;
        let val = m[2] ?? "";
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (!(key in process.env)) process.env[key] = val;
      }
    } catch {
      // env loading is best-effort
    }
  }
}

const EnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://supportpilot:supportpilot@localhost:28777/supportpilot"),
  LLM_PROVIDER: z.enum(["mock", "openai", "anthropic", "gemini"]).default("mock"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  OPENAI_MODEL: z.string().default("gpt-4o-mini"),
  ANTHROPIC_API_KEY: z.string().optional().default(""),
  ANTHROPIC_MODEL: z.string().default("claude-3-5-sonnet-latest"),
  GEMINI_API_KEY: z.string().optional().default(""),
  GEMINI_MODEL: z.string().default("gemini-3.6-flash"),
  MOCK_PRICE_IN_PER_MTOK: z.coerce.number().int().nonnegative().default(150),
  MOCK_PRICE_OUT_PER_MTOK: z.coerce.number().int().nonnegative().default(600),
  ALLOW_REAL_EXECUTION: z
    .string()
    .default("false")
    .transform((v) => v === "true"),
});

export type Config = z.infer<typeof EnvSchema>;

let cached: Config | null = null;

export function getConfig(): Config {
  if (cached) return cached;
  loadDotEnv();
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Invalid environment configuration: ${parsed.error.message}`,
    );
  }
  cached = parsed.data;
  return cached;
}
