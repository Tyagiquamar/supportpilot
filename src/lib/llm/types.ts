export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type CompletionRequest = {
  system: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
};

export type CompletionResult = {
  text: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  model: string;
};

export interface LlmProvider {
  readonly name: "mock" | "openai" | "anthropic" | "gemini";
  complete(req: CompletionRequest): Promise<CompletionResult>;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}
