// The surface that C# calls. It is compiled together with @langchain/core, from
// a copy placed in libs/langchain-core/src. Values cross the boundary as strings.
import { HumanMessage } from "./messages/human.js";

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
