import { getConfig } from "../config";
import type { CompletionRequest, CompletionResult, LlmProvider } from "./types";
import { estimateTokens } from "./types";

type ApiMessage = { role: "system" | "user" | "assistant"; content: string };

async function fetchJson(url: string, init: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`LLM API ${res.status}: ${text.slice(0, 500)}`);
    }
    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

export class OpenAiProvider implements LlmProvider {
  readonly name = "openai" as const;

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const cfg = getConfig();
    const started = Date.now();
    const messages: ApiMessage[] = [
      { role: "system", content: req.system },
      ...req.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    const body = {
      model: cfg.OPENAI_MODEL,
      messages,
      temperature: req.temperature ?? 0.2,
      max_tokens: req.maxTokens ?? 900,
    };
    const data = (await fetchJson(`${cfg.OPENAI_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(body),
    })) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      model?: string;
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return {
      text,
      tokensIn: data.usage?.prompt_tokens ?? estimateTokens(req.system + req.messages.map((m) => m.content).join("\n")),
      tokensOut: data.usage?.completion_tokens ?? estimateTokens(text),
      latencyMs: Date.now() - started,
      model: data.model ?? cfg.OPENAI_MODEL,
    };
  }
}

export class GeminiProvider implements LlmProvider {
  readonly name = "gemini" as const;

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const cfg = getConfig();
    const started = Date.now();
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: req.messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      generationConfig: {
        temperature: req.temperature ?? 0.2,
        maxOutputTokens: req.maxTokens ?? 900,
      },
    };
    const data = (await fetchJson(
      `https://generativelanguage.googleapis.com/v1beta/models/${cfg.GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": cfg.GEMINI_API_KEY,
        },
        body: JSON.stringify(body),
      },
    )) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      modelVersion?: string;
    };
    const text =
      data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return {
      text,
      tokensIn:
        data.usageMetadata?.promptTokenCount ??
        estimateTokens(req.system + req.messages.map((m) => m.content).join("\n")),
      tokensOut: data.usageMetadata?.candidatesTokenCount ?? estimateTokens(text),
      latencyMs: Date.now() - started,
      model: data.modelVersion ?? cfg.GEMINI_MODEL,
    };
  }
}

export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic" as const;

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    const cfg = getConfig();
    const started = Date.now();
    const body = {
      model: cfg.ANTHROPIC_MODEL,
      max_tokens: req.maxTokens ?? 900,
      temperature: req.temperature ?? 0.2,
      system: req.system,
      messages: req.messages
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: m.content })),
    };
    const data = (await fetchJson("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": cfg.ANTHROPIC_API_KEY ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(body),
    })) as {
      content?: Array<{ text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      model?: string;
    };
    const text = data.content?.map((c) => c.text ?? "").join("") ?? "";
    return {
      text,
      tokensIn: data.usage?.input_tokens ?? estimateTokens(req.system + req.messages.map((m) => m.content).join("\n")),
      tokensOut: data.usage?.output_tokens ?? estimateTokens(text),
      latencyMs: Date.now() - started,
      model: data.model ?? cfg.ANTHROPIC_MODEL,
    };
  }
}
