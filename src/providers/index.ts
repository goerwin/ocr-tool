import type { AppConfig } from "../config.ts";
import type { VisionProvider } from "../types.ts";
import { GeminiProvider } from "./gemini.ts";

export type ProviderName = "gemini";

/**
 * Factory for vision providers. Add new backends here (e.g. openai, anthropic,
 * tesseract) so the rest of the pipeline stays provider-agnostic.
 */
export function createProvider(
  name: ProviderName,
  config: AppConfig
): VisionProvider {
  switch (name) {
    case "gemini":
      return new GeminiProvider({
        apiKey: config.geminiApiKey,
        model: config.geminiModel,
      });
    default:
      throw new Error(`Unknown provider: ${name satisfies never}`);
  }
}
