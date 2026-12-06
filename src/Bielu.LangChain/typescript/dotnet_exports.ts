// The surface that C# calls. It is compiled together with the SDK as published to npm:
// its imports are package imports, as an application writes them. Values cross the boundary as strings.
import { AIMessage, AIMessageChunk, HumanMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import type { BaseMessage } from "@langchain/core/messages";
import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { RunnableLambda } from "@langchain/core/runnables";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import type { ChatResult } from "@langchain/core/outputs";
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";

/** What C# provides for one answer: it settles the promise through resolve and reject (an id), on the JavaScript thread */
type Host = (input: string, resolve: (answer: string) => void, reject: (id: string) => void) => void;

/** What C# provides for a streamed answer: it calls onChunk for each piece, then done or fail (an id) */
type StreamHost = (input: string, onChunk: (text: string) => void, done: () => void, fail: (id: string) => void) => void;

/** C# keeps the exception its client threw; the id travels through JavaScript so that C# can throw the original */
function hostError(id: string): Error {
  const error = new Error("The C# function failed");
  (error as any).hostId = id;
  return error;
}

/** A chat model whose answers come from C#, where an IChatClient produces them */
class HostChatModel extends BaseChatModel {
  host: Host;
  streamHost: StreamHost;

  constructor(host: Host, streamHost: StreamHost) {
    super({});
    this.host = host;
    this.streamHost = streamHost;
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
    const pieces: string[] = [];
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
      toPayload(messages),
      text => { pieces.push(text); signal(); },
      () => { finished = true; signal(); },
      id => { failure = id; finished = true; signal(); },
    );
    while (true) {
      while (next < pieces.length) {
        const text = pieces[next++];
        yield new ChatGenerationChunk({ text, message: new AIMessageChunk(text) });
        if (runManager) await runManager.handleLLMNewToken(text);
      }
      if (failure !== undefined) throw hostError(failure);
      if (finished) return;
      await new Promise<void>(resolve => { wake = resolve; });
    }
  }
}

/** The text of a message. The content is read directly when it is a string, as the text getter walks more of the message. */
function textOf(message: any): string {
  return typeof message.content === "string" ? message.content : message.text;
}

function wireMessage(message: any): any {
  const text = textOf(message);
  const calls = message.tool_calls;
  return {
    type: message.type,
    content: text,
    text,
    toolCalls: calls && calls.length > 0 ? calls.map((c: any) => ({ id: c.id, name: c.name, args: c.args })) : undefined,
    toolCallId: message.tool_call_id,
  };
}

function toPayload(messages: BaseMessage[]): string {
  return JSON.stringify(messages.map(message => {
    const wire = wireMessage(message);
    return { role: wire.type, content: wire.content, toolCalls: wire.toolCalls, toolCallId: wire.toolCallId };
  }));
}

/** One step of a chain, as C# describes it. hosts holds a (host, streamHost) pair for each model. */
interface Step {
  kind: string;
  template?: string;
  model?: number;
  steps?: Step[];
  tools?: { name: string; description: string; host: number }[];
}

/** The tools of C#, as LangChain tools. C# binds and checks the arguments, so the schema here accepts any. definition.host is the position of the tool function in hosts, after the pair of each model. */
function buildTools(definitions: { name: string; description: string; host: number }[], hosts: any[]): any {
  const byName: { [name: string]: any } = {};
  for (const definition of definitions) {
    const host: Host = hosts[definition.host];
    byName[definition.name] = tool(
      (input: any) => new Promise<string>((resolve, reject) => host(JSON.stringify(input), resolve, id => reject(hostError(id)))),
      { name: definition.name, description: definition.description, schema: z.any() } as any,
    );
  }
  return RunnableLambda.from(async (message: any) => {
    const calls = message.tool_calls || message.toolCalls || [];
    const results = [];
    for (const call of calls) {
      const found = byName[call.name];
      if (!found) throw new Error("No tool is named " + call.name);
      results.push(await found.invoke({ id: call.id, name: call.name, args: call.args, type: "tool_call" }));
    }
    return results;
  });
}

function build(step: Step, hosts: any[]): any {
  switch (step.kind) {
    case "prompt":
      return PromptTemplate.fromTemplate(step.template as string);
    case "model":
      return new HostChatModel(hosts[(step.model as number) * 2], hosts[(step.model as number) * 2 + 1]);
    case "tools":
      return buildTools(step.tools as { name: string; description: string; host: number }[], hosts);
    case "stringParser":
      return new StringOutputParser();
    case "sequence": {
      const steps = step.steps as Step[];
      let chain = build(steps[0], hosts);
      for (let i = 1; i < steps.length; i++) chain = chain.pipe(build(steps[i], hosts));
      return chain;
    }
    default:
      throw new Error("Unknown chain step: " + step.kind);
  }
}

/** What C# receives for the value a step produced: any step can be the last one */
function toData(value: any): any {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(toData);
  // A message is recognised by its shape; instanceof is not reliable across the linked modules
  if (value && typeof value.type === "string" && "content" in value) return wireMessage(value);
  if (value && typeof value.toChatMessages === "function") {
    return {
      text: value.toString(),
      messages: value.toChatMessages().map((m: BaseMessage) => wireMessage(m)),
    };
  }
  return value;
}

/** A PromptValue that C# serialised holds messages; a model takes those as a list of messages. */
function fromData(json: string): any {
  const value = JSON.parse(json);
  if (value && typeof value.text === "string" && "messages" in value && !Array.isArray(value.messages)) return value.text;
  if (value && Array.isArray(value.messages) && typeof value.text === "string") {
    return value.messages.map((m: any) => ({ type: m.type, content: m.content, tool_calls: m.toolCalls, tool_call_id: m.toolCallId }));
  }
  return value;
}

/** Errors travel as data, with the id of a C# exception when the failure began in C# */
async function settle(work: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify({ ok: true, value: await work() });
  } catch (error: any) {
    return JSON.stringify({
      ok: false,
      name: (error && error.name) || "Error",
      message: (error && error.message) || String(error),
      hostId: error && error.hostId,
    });
  }
}

export function invoke(spec: string, input: string, ...hosts: any[]): Promise<string> {
  return settle(async () => toData(await build(JSON.parse(spec), hosts).invoke(fromData(input))));
}

/** The inputs arrive as a JSON array and the outputs leave as one */
export function batch(spec: string, inputs: string, ...hosts: any[]): Promise<string> {
  return settle(async () => (await build(JSON.parse(spec), hosts).batch((JSON.parse(inputs) as string[]).map(i => fromData(JSON.stringify(i))))).map(toData));
}

/** Calls onChunk with each chunk as JSON. A chunk is what the last step streams, not the final value. */
export function stream(spec: string, input: string, onChunk: (chunk: string) => void, ...hosts: any[]): Promise<string> {
  return settle(async () => {
    let count = 0;
    for await (const chunk of await build(JSON.parse(spec), hosts).stream(fromData(input))) {
      onChunk(JSON.stringify(toData(chunk)));
      count++;
    }
    return count;
  });
}

/** Settles after a timer, so that the event loop has to run for it to finish */
export async function later(value: string): Promise<string> {
  await new Promise<void>(resolve => setTimeout(resolve, 5));
  return "later: " + value;
}

/** Awaits a function that C# provides, as a chat model will await a client */
export async function callHost(
  host: (input: string, resolve: (answer: string) => void, reject: (reason: string) => void) => void,
  value: string,
): Promise<string> {
  // C# settles the promise through resolve and reject, from the JavaScript thread
  const answer = await new Promise<string>((resolve, reject) => host(value, resolve, reject));
  return "host said: " + answer;
}

export async function failLater(message: string): Promise<string> {
  await new Promise<void>(resolve => setTimeout(resolve, 5));
  throw new Error(message);
}

export function createHumanMessage(content: string): string {
  const message = new HumanMessage(content);
  return JSON.stringify({ type: message.type, content: message.content, text: message.text });
}

