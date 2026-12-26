// An agent: LangChain's createAgent over a model and tools that live in C#.
import { createAgent } from "langchain";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { coerceMessageLikeToMessage } from "@langchain/core/messages";
import { Runnable } from "@langchain/core/runnables";
import type { Listener } from "./listener.js";
import { HostChatModel } from "./models.js";
import { makeTools } from "./tools.js";
import type { ToolDefinition } from "./tools.js";

/**
 * The messages of a conversation, from a string, a PromptValue or a list of messages.
 * As real messages, because the graph of the agent makes one of a plain object three times: twice to look for its id.
 */
function conversation(input: any): any[] {
  if (typeof input === "string") return [message({ type: "human", content: input })];
  if (typeof input.toChatMessages === "function") return input.toChatMessages();
  return Array.isArray(input) ? input.map(message) : input;
}

/** What cannot be a message stays as it is, so that the graph refuses it with its own error */
function message(like: any): any {
  try {
    return coerceMessageLikeToMessage(like);
  } catch {
    return like;
  }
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
  /** A model of a provider package, which streams only when a handler prefers it */
  provider: boolean;
  /** Where the model and the tools in C# leave their messages */
  listener: Listener;

  constructor(agent: any, provider: boolean, listener: Listener) {
    super();
    this.agent = agent;
    this.provider = provider;
    this.listener = listener;
  }

  async invoke(input: any): Promise<any> {
    return await this.agent.invoke({ messages: conversation(input) });
  }

  /**
   * Runs the agent and calls each with every message at the moment it is made. C# takes the messages this way: a stream
   * would carry each of them through a queue, two generators and a ReadableStream to the same function.
   * When each throws, no more messages come and the promise is rejected with that error.
   * With direct, each only passes messages on to the caller in C#, so a model in C# may give the caller its text without each.
   * Such a model and its tools also hand over the messages themselves: with a handler, LangChain makes a manager of callbacks
   * and several events for every step.
   */
  streamTo(input: any, each: (message: any) => void, direct = false): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let open = true;
      const push = (message: any) => {
        if (!open) return;
        try {
          each(message);
        } catch (error) {
          open = false;
          reject(error);
        }
      };
      const listens = direct && !this.provider && this.listener.push === undefined;
      if (listens) this.listener.push = push;
      const close = () => {
        open = false;
        if (listens) this.listener.push = undefined;
      };
      this.agent.invoke({ messages: conversation(input) }, listens ? undefined : { callbacks: [this.handler(push, direct)] }).then(
        () => { close(); resolve(); },
        (error: unknown) => { close(); reject(error); },
      );
    });
  }

  private handler(push: (message: any) => void, direct: boolean): any {
    // Made a real handler here, once: LangChain would wrap a plain object again for each step and each piece of a stream
    return BaseCallbackHandler.fromMethods({
      // Tells the model to hand over its tokens as they come; see HostChatModel
      bielu_stream: true,
      bielu_direct: direct,
      // Tells a model of a provider package the same. Not the model in C#, which then would put its message together from chunks
      lc_prefer_streaming: this.provider,
      // Called at once, not through the queue of LangChain for handlers in the background: these only put a message in a list
      awaitHandlers: true,
      // No use for the events of the steps of the graph
      ignoreChain: true,
      ignoreRetriever: true,
      ignoreCustomEvent: true,
      handleLLMNewToken: (token: string, _index?: unknown, _runId?: unknown, _parentRunId?: unknown, _tags?: unknown, fields?: any) => {
        // A provider may report the pieces of a tool call's arguments as tokens (Anthropic does); the call comes whole at the end
        if (fields?.chunk?.message?.tool_call_chunks?.length > 0) return;
        push({ type: "ai", content: token });
      },
      // The text of a turn was streamed already, so a message that asks for tools carries only its calls
      handleLLMEnd: (output: any) => {
        const message = output.generations?.[0]?.[0]?.message;
        if (message?.tool_calls?.length > 0) push({ type: "ai", content: "", tool_calls: message.tool_calls });
      },
      handleToolEnd: (output: any) => { if (output && output.type === "tool") push(output); },
    } as any);
  }

  /** For an agent that is a step of a chain */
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
    this.streamTo(input, message => { queue.push(message); signal(); }).then(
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

export function buildAgent(model: HostChatModel, definitions: ToolDefinition[], hosts: any[], provider = false): any {
  const listener: Listener = {};
  if (!provider) model.listener = listener;
  return new AgentRunnable(createAgent({ model: model as any, tools: makeTools(definitions, hosts, provider, listener) }), provider, listener);
}
