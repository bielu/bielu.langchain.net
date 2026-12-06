// The surface that C# calls. It is compiled together with the SDK as published to npm:
// its imports are package imports, as an application writes them. Values cross the boundary as strings.
import { HumanMessage } from "@langchain/core/messages";
import { SimpleChatModel } from "@langchain/core/language_models/chat_models";
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import type { BaseMessage } from "@langchain/core/messages";

/** What C# provides: it settles the promise through resolve and reject, on the JavaScript thread */
type Host = (input: string, resolve: (answer: string) => void, reject: (reason: string) => void) => void;

/** A chat model whose answers come from C#, where an IChatClient produces them */
class HostChatModel extends SimpleChatModel {
  host: Host;

  constructor(host: Host) {
    super({});
    this.host = host;
  }

  _llmType(): string {
    return "host";
  }

  async _call(messages: BaseMessage[]): Promise<string> {
    const payload = JSON.stringify(messages.map(message => ({ role: message.type, content: message.text })));
    return new Promise<string>((resolve, reject) => this.host(payload, resolve, reject));
  }
}

/** prompt -> model -> string parser, the chain that #22 compared with Node on the linked build */
export async function runChain(host: Host, topic: string): Promise<string> {
  const chain = PromptTemplate.fromTemplate("Tell me about {topic}.")
    .pipe(new HostChatModel(host))
    .pipe(new StringOutputParser());
  return await chain.invoke({ topic });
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
