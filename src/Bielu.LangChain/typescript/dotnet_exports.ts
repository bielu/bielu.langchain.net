// The surface that C# calls. It is compiled together with @langchain/core, from
// a copy placed in libs/langchain-core/src. Values cross the boundary as strings.
import { HumanMessage } from "./messages/human.js";

export function createHumanMessage(content: string): string {
  const message = new HumanMessage(content);
  return JSON.stringify({ type: message.type, content: message.content, text: message.text });
}
