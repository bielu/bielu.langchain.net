// The chat model of a chain. Its answers come from C#, where an IChatClient produces them.
import { AIMessage, AIMessageChunk, BaseMessage } from "@langchain/core/messages";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import type { ChatResult } from "@langchain/core/outputs";
import { v7 } from "@langchain/core/utils/uuid";
import { hostError } from "./host.js";
import type { Host, StreamHost } from "./host.js";
import type { Listener, Push } from "./listener.js";
import { textOf, wireMessage } from "./messages.js";
import { isUnobserved } from "./unobserved.js";

/** A chat model whose answers come from C#, where an IChatClient produces them */
export class HostChatModel extends BaseChatModel {
  /** Looked up at each call, because a chain is used again with the functions of the next one (reuse.ts) */
  host: Host;
  streamHost: StreamHost;
  /** Set by the agent that this model belongs to */
  listener?: Listener;

  /** Its pair of functions is at position first of hosts */
  constructor(hosts: any[], first: number) {
    super({});
    this.host = (input, resolve, reject) => hosts[first](input, resolve, reject);
    this.streamHost = (input, onChunk, done, fail, direct) => hosts[first + 1](input, onChunk, done, fail, direct);
  }

  /** An agent binds its tools to the model. C# attaches their declarations to each request, so nothing changes here. */
  bindTools(_tools: unknown): this {
    return this;
  }

  /** Without anyone to tell about the call, an agent gets the answer straight from C# */
  async invoke(input: any, options?: any): Promise<any> {
    const push = this.listener?.push;
    if (push === undefined || !Array.isArray(input) || !input.every((message: any) => BaseMessage.isInstance(message)) || this.cache || this.outputVersion === "v1" || options?.outputVersion !== undefined || !isUnobserved(this, options)) {
      return super.invoke(input, options);
    }
    return (await this.answerTo(push, toPayload(input))).generations[0].message;
  }

  _llmType(): string {
    return "host";
  }

  /** C# answers with JSON: the text, and the tool calls the model asked for */
  async _generate(messages: BaseMessage[], _options?: unknown, runManager?: any): Promise<ChatResult> {
    const payload = toPayload(messages);
    const push = this.listener?.push;
    if (push !== undefined) return await this.answerTo(push, payload, runManager);
    // An agent that streams asks for the tokens as they come, and still gets a whole message back. A message that
    // is put together from chunks stops the graph of the agent after its first call once it is compiled.
    if (runManager?.handlers?.some((handler: any) => handler.bielu_stream)) {
      // Nobody else listens: each piece goes to the handler at once, not through the machinery for handlers in general
      if (runManager.handlers.length === 1) return answerOf(await this.passOn(payload, runManager.handlers[0]));
      let text = "";
      const calls: any[] = [];
      for await (const piece of this.pieces(payload)) {
        if (piece.text.length > 0) {
          text += piece.text;
          await runManager.handleLLMNewToken(piece.text);
        }
        for (const call of piece.toolCalls) calls.push({ id: call.id, name: call.name, args: call.args, type: "tool_call" });
      }
      return answerOf({ text, calls });
    }
    const answer = JSON.parse(await new Promise<string>((resolve, reject) => this.host(payload, resolve, id => reject(hostError(id)))));
    const toolCalls = answer.toolCalls.map((call: any) => ({ id: call.id, name: call.name, args: call.args, type: "tool_call" }));
    return { generations: [{ text: answer.text, message: new AIMessage({ content: answer.text, tool_calls: toolCalls }) }] };
  }

  /** Answers for an agent that takes its messages without callbacks. Handlers are there only when something else asked for them, as tracing does. */
  private async answerTo(push: Push, payload: string, runManager?: any): Promise<ChatResult> {
    const observed = runManager?.handlers?.length > 0;
    const answer = await this.passOn(payload, {
      bielu_direct: !observed,
      handleLLMNewToken: (token: string) => {
        push({ type: "ai", content: token });
        // Handlers report their own errors, and the answer does not wait for them
        if (observed) void runManager.handleLLMNewToken(token);
      },
    });
    const result = answerOf(answer);
    const message = result.generations[0].message as AIMessage;
    // LangChain names a message after its run, and without callbacks there is none
    if (runManager === undefined) message.id = "run-" + v7();
    // The text was handed over already, so a message that asks for tools carries only its calls
    if (!answer.handedOver && message.tool_calls!.length > 0) push({ type: "ai", content: "", tool_calls: message.tool_calls });
    return result;
  }

  /** Hands each piece of text that C# streams to the handler, and returns the whole answer. When handedOver, the caller of the run has all of it. */
  private passOn(payload: string, handler: any): Promise<{ text: string; calls: any[]; handedOver: boolean }> {
    return new Promise((resolve, reject) => {
      let text = "";
      const calls: any[] = [];
      this.streamHost(
        payload,
        (piece, isText) => {
          try {
            const { text: more, toolCalls } = isText ? { text: piece, toolCalls: [] } : JSON.parse(piece);
            if (more.length > 0) {
              text += more;
              handler.handleLLMNewToken(more);
            }
            for (const call of toolCalls) calls.push({ id: call.id, name: call.name, args: call.args, type: "tool_call" });
          } catch (error) {
            reject(error);
          }
        },
        whole => resolve({ text: whole === undefined ? text : whole, calls, handedOver: whole !== undefined }),
        id => reject(hostError(id)),
        handler.bielu_direct === true,
      );
    });
  }

  async *_streamResponseChunks(messages: BaseMessage[], _options: unknown, runManager?: any): AsyncGenerator<ChatGenerationChunk> {
    let calls = 0;
    for await (const { text, toolCalls } of this.pieces(toPayload(messages))) {
      // A client hands over each call whole, so a call is one chunk with all its arguments
      const tool_call_chunks = toolCalls.map((call: any) => ({ id: call.id, name: call.name, args: JSON.stringify(call.args ?? {}), index: calls++, type: "tool_call_chunk" as const }));
      yield new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text, tool_call_chunks }) });
      if (runManager && text.length > 0) await runManager.handleLLMNewToken(text);
    }
  }

  /** What C# streams, as the text and the tool calls of each update */
  private async *pieces(payload: string): AsyncGenerator<{ text: string; toolCalls: any[] }> {
    // C# pushes pieces as it gets them; this turns the pushes into a sequence to pull from
    const received: { text: string; toolCalls: any[] }[] = [];
    let next = 0;
    let finished = false;
    let failure: string | undefined;
    let wake: (() => void) | undefined;
    const signal = () => {
      const resume = wake;
      wake = undefined;
      if (resume) resume();
    };
    this.streamHost(
      payload,
      (piece, isText) => { received.push(isText ? { text: piece, toolCalls: [] } : JSON.parse(piece)); signal(); },
      () => { finished = true; signal(); },
      id => { failure = id; finished = true; signal(); },
      false,
    );
    while (true) {
      while (next < received.length) yield received[next++];
      if (failure !== undefined) throw hostError(failure);
      if (finished) return;
      await new Promise<void>(resolve => { wake = resolve; });
    }
  }
}

function answerOf({ text, calls }: { text: string; calls: any[] }): ChatResult {
  return { generations: [{ text, message: new AIMessage({ content: text, tool_calls: calls }) }] };
}

/**
 * A conversation for the model in C# (ModelHost reads it). For each message a line with its type and the lengths of its text, of the id of
 * the call it answers (-1 for none) and of its tool calls, then these three. Only the tool calls are JSON: most of a
 * conversation is text, which would be escaped here and read back there for each request.
 */
export function toPayload(messages: BaseMessage[]): string {
  let payload = "";
  for (const message of messages as any[]) {
    const text = textOf(message) ?? "";
    const id = message.tool_call_id;
    const calls = message.tool_calls?.length > 0 ? JSON.stringify(wireMessage(message).toolCalls) : "";
    payload += `${message.type} ${text.length} ${id == null ? -1 : id.length} ${calls.length}\n${text}${id ?? ""}${calls}`;
  }
  return payload;
}
