// The surface that C# calls. It is compiled together with the SDK as published to npm:
// its imports are package imports, as an application writes them. Values cross the boundary as strings.
import { AIMessageChunk, HumanMessage } from "@langchain/core/messages";
import { SimpleChatModel } from "@langchain/core/language_models/chat_models";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import type { BaseMessage } from "@langchain/core/messages";

/** What C# provides for one answer: it settles the promise through resolve and reject, on the JavaScript thread */
type Host = (input: string, resolve: (answer: string) => void, reject: (reason: string) => void) => void;

/** What C# provides for a streamed answer: it calls onChunk for each piece, then done or fail */
type StreamHost = (input: string, onChunk: (text: string) => void, done: () => void, fail: (reason: string) => void) => void;

/** A chat model whose answers come from C#, where an IChatClient produces them */
class HostChatModel extends SimpleChatModel {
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

  async _call(messages: BaseMessage[]): Promise<string> {
    const payload = toPayload(messages);
    return new Promise<string>((resolve, reject) => this.host(payload, resolve, reject));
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
      reason => { failure = reason; finished = true; signal(); },
    );
    while (true) {
      while (next < pieces.length) {
        const text = pieces[next++];
        yield new ChatGenerationChunk({ text, message: new AIMessageChunk(text) });
        if (runManager) await runManager.handleLLMNewToken(text);
      }
      if (failure !== undefined) throw new Error(failure);
      if (finished) return;
      await new Promise<void>(resolve => { wake = resolve; });
    }
  }
}

function toPayload(messages: BaseMessage[]): string {
  return JSON.stringify(messages.map(message => ({ role: message.type, content: message.text })));
}

/** prompt -> model -> string parser, the chain that #22 compared with Node on the linked build */
function buildChain(host: Host, streamHost: StreamHost) {
  return PromptTemplate.fromTemplate("Tell me about {topic}.")
    .pipe(new HostChatModel(host, streamHost))
    .pipe(new StringOutputParser());
}

export async function runChain(host: Host, streamHost: StreamHost, topic: string): Promise<string> {
  return await buildChain(host, streamHost).invoke({ topic });
}

/** The topics arrive as a JSON array and the answers leave as one */
export async function runChainBatch(host: Host, streamHost: StreamHost, topics: string): Promise<string> {
  const inputs = (JSON.parse(topics) as string[]).map(topic => ({ topic }));
  return JSON.stringify(await buildChain(host, streamHost).batch(inputs));
}

/** Calls onChunk with each piece of the answer as it arrives */
export async function runChainStream(host: Host, streamHost: StreamHost, topic: string, onChunk: (text: string) => void): Promise<string> {
  let count = 0;
  for await (const chunk of await buildChain(host, streamHost).stream({ topic })) {
    onChunk(chunk);
    count++;
  }
  return String(count);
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
