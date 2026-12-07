// The chat model of a chain. Its answers come from C#, where an IChatClient produces them.
import { AIMessage, AIMessageChunk } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import type { ChatResult } from "@langchain/core/outputs";
import { hostError } from "./host.js";
import type { Host, StreamHost } from "./host.js";
import { wireMessage } from "./messages.js";

/** A chat model whose answers come from C#, where an IChatClient produces them */
export class HostChatModel extends BaseChatModel {
  host: Host;
  streamHost: StreamHost;

  constructor(host: Host, streamHost: StreamHost) {
    super({});
    this.host = host;
    this.streamHost = streamHost;
  }

  /** An agent binds its tools to the model. C# attaches their declarations to each request, so nothing changes here. */
  bindTools(_tools: unknown): this {
    return this;
  }

  _llmType(): string {
    return "host";
  }

  /** C# answers with JSON: the text, and the tool calls the model asked for */
  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const payload = toPayload(messages);
    const answer = JSON.parse(await new Promise<string>((resolve, reject) => this.host(payload, resolve, id => reject(hostError(id)))));
    const toolCalls = answer.toolCalls.map((call: any) => ({ id: call.id, name: call.name, args: call.args, type: "tool_call" }));
    return { generations: [{ text: answer.text, message: new AIMessage({ content: answer.text, tool_calls: toolCalls }) }] };
  }

  async *_streamResponseChunks(messages: BaseMessage[], _options: unknown, runManager?: any): AsyncGenerator<ChatGenerationChunk> {
    // C# pushes pieces as it gets them; this turns the pushes into a sequence to pull from
    const pieces: { text: string; toolCalls: any[] }[] = [];
    let next = 0;
    let calls = 0;
    let finished = false;
    let failure: string | undefined;
    let wake: (() => void) | undefined;
    const signal = () => {
      const resume = wake;
      wake = undefined;
      if (resume) resume();
    };
    this.streamHost(
      toPayload(messages),
      piece => { pieces.push(JSON.parse(piece)); signal(); },
      () => { finished = true; signal(); },
      id => { failure = id; finished = true; signal(); },
    );
    while (true) {
      while (next < pieces.length) {
        const { text, toolCalls } = pieces[next++];
        // A client hands over each call whole, so a call is one chunk with all its arguments
        const tool_call_chunks = toolCalls.map((call: any) => ({ id: call.id, name: call.name, args: JSON.stringify(call.args ?? {}), index: calls++, type: "tool_call_chunk" as const }));
        yield new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text, tool_call_chunks }) });
        if (runManager && text.length > 0) await runManager.handleLLMNewToken(text);
      }
      if (failure !== undefined) throw hostError(failure);
      if (finished) return;
      await new Promise<void>(resolve => { wake = resolve; });
    }
  }
}

export function toPayload(messages: BaseMessage[]): string {
  return JSON.stringify(messages.map(message => {
    const wire = wireMessage(message);
    return { role: wire.type, content: wire.content, toolCalls: wire.toolCalls, toolCallId: wire.toolCallId };
  }));
}
