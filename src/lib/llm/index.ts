import { getConfig } from "../config";
import { logWarn } from "../logger";
import { MockProvider } from "./mock";
import { AnthropicProvider, OpenAiProvider } from "./providers";
import type { LlmProvider } from "./types";

const g = globalThis as unknown as { __spProvider?: LlmProvider };

export function getProvider(): LlmProvider {
  if (g.__spProvider) return g.__spProvider;
  const cfg = getConfig();
  let provider: LlmProvider | null = null;
  try {
    if (cfg.LLM_PROVIDER === "openai" && cfg.OPENAI_API_KEY) {
      provider = new OpenAiProvider();
    } else if (cfg.LLM_PROVIDER === "anthropic" && cfg.ANTHROPIC_API_KEY) {
      provider = new AnthropicProvider();
    }
  } catch (err) {
    logWarn("llm.provider.init_failed", { err: String(err) });
  }
  if (!provider) provider = new MockProvider();
  g.__spProvider = provider;
  return provider;
}
