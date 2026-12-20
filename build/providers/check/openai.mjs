import { ChatOpenAI } from "@langchain/openai";
import { base, check } from "./steps.mjs";

export const run = () => check("openai", model => new ChatOpenAI({ model, apiKey: "none", maxRetries: 0, useResponsesApi: false, streamUsage: true, configuration: { baseURL: base() + "/v1" } }));
