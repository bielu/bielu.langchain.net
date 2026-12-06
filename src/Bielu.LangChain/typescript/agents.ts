// An agent: LangChain's createAgent over a model and tools that live in C#.
import { createAgent } from "langchain";
import { RunnableLambda } from "@langchain/core/runnables";
import { HostChatModel } from "./models.js";
import { makeTools } from "./tools.js";
import type { ToolDefinition } from "./tools.js";

/** Takes the messages of the conversation and returns the conversation with what the agent added */
export function buildAgent(model: HostChatModel, definitions: ToolDefinition[], hosts: any[]): any {
  const agent = createAgent({ model: model as any, tools: makeTools(definitions, hosts) });
  return RunnableLambda.from(async (input: any) => {
    const messages = typeof input === "string" ? [{ type: "human", content: input }]
      : typeof input.toChatMessages === "function" ? input.toChatMessages() : input;
    return await agent.invoke({ messages });
  });
}

