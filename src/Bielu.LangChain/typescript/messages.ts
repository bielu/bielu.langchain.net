// Messages and values as they cross the boundary: C# sees plain data, LangChain sees its own classes.
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";

/** The text of a message. The content is read directly when it is a string, as the text getter walks more of the message. */
export function textOf(message: any): string {
  return typeof message.content === "string" ? message.content : message.text;
}

/** The text of a piece of a model's answer, when C# needs nothing else of it: it is handed over without JSON */
export function onlyText(value: any): string | undefined {
  if (!value || value.type !== "ai" || typeof value.content !== "string") return undefined;
  return value.tool_calls?.length > 0 || value.tool_call_id !== undefined ? undefined : value.content;
}

export function wireMessage(message: any): any {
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

/** What C# receives for the value a step produced: any step can be the last one */
export function toData(value: any): any {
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
  // The state an agent ends in: the whole conversation
  if (value && Array.isArray(value.messages)) return { messages: value.messages.map((m: any) => wireMessage(m)) };
  return value;
}

/** What MessageText.Input of C# writes for an agent: a conversation in the format of toPayload, after a mark that no JSON starts with */
function conversationOf(data: string): any[] {
  const messages: any[] = [];
  let at = 1;
  while (at < data.length) {
    const end = data.indexOf("\n", at);
    const [type, length, idLength, callsLength] = data.slice(at, end).split(" ");
    const text = end + 1;
    const id = text + Number(length);
    const calls = id + Math.max(Number(idLength), 0);
    at = calls + Number(callsLength);
    const content = data.slice(text, id);
    if (type === "human") messages.push(new HumanMessage({ content }));
    else if (type === "system") messages.push(new SystemMessage({ content }));
    else messages.push({ type, content, tool_calls: at > calls ? JSON.parse(data.slice(calls, at)) : undefined, tool_call_id: idLength === "-1" ? undefined : data.slice(id, calls) });
  }
  return messages;
}

/** A PromptValue that C# serialised holds messages; a model takes those as a list of messages. */
export function fromData(json: string): any {
  if (json.charCodeAt(0) === 35) return conversationOf(json);
  const value = JSON.parse(json);
  if (value && typeof value.text === "string" && "messages" in value && !Array.isArray(value.messages)) return value.text;
  if (value && Array.isArray(value.messages) && typeof value.text === "string") {
    return value.messages.map((m: any) => ({ type: m.type, content: m.content, tool_calls: m.toolCalls, tool_call_id: m.toolCallId }));
  }
  return value;
}
