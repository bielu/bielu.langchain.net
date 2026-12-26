// The surface that C# calls. It is compiled together with the SDK as published to npm:
// its imports are package imports, as an application writes them. Values cross the boundary as strings.
import "./polyfills.js";
import { HumanMessage } from "@langchain/core/messages";
import { settle } from "./host.js";
import { fromData, onlyText, toData } from "./messages.js";
import { withChain } from "./reuse.js";

export function invoke(spec: string, input: string, ...hosts: any[]): Promise<string> {
  return settle(() => withChain(spec, hosts, async chain => toData(await chain.invoke(fromData(input)))));
}

/** The inputs arrive as a JSON array and the outputs leave as one */
export function batch(spec: string, inputs: string, ...hosts: any[]): Promise<string> {
  return settle(() => withChain(spec, hosts, async chain => (await chain.batch((JSON.parse(inputs) as string[]).map(i => fromData(JSON.stringify(i))))).map(toData)));
}

/** Calls onChunk with each chunk: the text of a model as it is, with true, and everything else as JSON. A chunk is what the last step streams, not the final value. */
export function stream(spec: string, input: string, onChunk: (chunk: string, isText: boolean) => void, ...hosts: any[]): Promise<string> {
  return settle(() => withChain(spec, hosts, async chain => {
    let count = 0;
    const pass = (chunk: any) => {
      const text = onlyText(chunk);
      if (text !== undefined) onChunk(text, true);
      else onChunk(JSON.stringify(toData(chunk)), false);
      count++;
    };
    // An agent hands its messages over itself
    if (typeof chain.streamTo === "function") await chain.streamTo(fromData(input), pass, true);
    else for await (const chunk of await chain.stream(fromData(input))) pass(chunk);
    return count;
  }));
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



