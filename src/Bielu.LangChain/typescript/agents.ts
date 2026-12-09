// An agent: LangChain's createAgent over a model and tools that live in C#.
import { createAgent } from "langchain";
import { Runnable } from "@langchain/core/runnables";
import { HostChatModel } from "./models.js";
import { makeTools } from "./tools.js";
import type { ToolDefinition } from "./tools.js";

/** The messages of a conversation, from a string, a PromptValue or a list of messages */
function conversation(input: any): any[] {
  if (typeof input === "string") return [{ type: "human", content: input }];
  return typeof input.toChatMessages === "function" ? input.toChatMessages() : input;
}

/**
 * Invoking runs the agent and returns the conversation with what the agent added.
 * Streaming runs it the same way and yields the messages as they are made: pieces of the model's answer,
 * the calls it asks for, and each tool's result. They are taken from callbacks, because the stream of the
 * graph itself stops after the first model call once it is compiled.
 */
class AgentRunnable extends Runnable<any, any> {
  lc_namespace = ["bielu", "agent"];
  agent: any;

  constructor(agent: any) {
    super();
    this.agent = agent;
  }

  async invoke(input: any): Promise<any> {
    return await this.agent.invoke({ messages: conversation(input) });
  }

  async *_streamIterator(input: any): AsyncGenerator<any> {
    const queue: any[] = [];
    let next = 0;
    let finished = false;
    let failed = false;
    let failure: unknown;
    let wake: (() => void) | undefined;
    const signal = () => {
      const resume = wake;
      wake = undefined;
      if (resume) resume();
    };
    const push = (message: any) => { queue.push(message); signal(); };
    const handler = {
      // Tells the model to hand over its tokens as they come; see HostChatModel
      bielu_stream: true,
      handleLLMNewToken: (token: string) => push({ type: "ai", content: token }),
      // The text of a turn was streamed already, so a message that asks for tools carries only its calls
      handleLLMEnd: (output: any) => {
        const message = output.generations?.[0]?.[0]?.message;
        if (message?.tool_calls?.length > 0) push({ type: "ai", content: "", tool_calls: message.tool_calls });
      },
      handleToolEnd: (output: any) => { if (output && output.type === "tool") push(output); },
    };
    this.agent.invoke({ messages: conversation(input) }, { callbacks: [handler] }).then(
      () => { finished = true; signal(); },
      (error: unknown) => { failure = error; failed = true; finished = true; signal(); },
    );
    while (true) {
      while (next < queue.length) yield queue[next++];
      if (failed) throw failure;
      if (finished) return;
      await new Promise<void>(resolve => { wake = resolve; });
    }
  }
}

export function buildAgent(model: HostChatModel, definitions: ToolDefinition[], hosts: any[]): any {
  return new AgentRunnable(createAgent({ model: model as any, tools: makeTools(definitions, hosts) }));
}
