import { ChatAnthropic } from "@langchain/anthropic";
import { base, check } from "./steps.mjs";

export const run = () => check("anthropic", model => new ChatAnthropic({ model, apiKey: "none", maxRetries: 0, maxTokens: 100, anthropicApiUrl: base() }));
