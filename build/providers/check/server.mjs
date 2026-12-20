// Stands in for the services of OpenAI and Anthropic and for an MCP server, on a local port. No key, no network.
//   node server.mjs <port file>
// A question is answered with a call of the tool "add"; the result of a tool is answered with a text that contains it.
import fs from "node:fs";
import http from "node:http";

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let answered = 0; // each answer has an id of its own: a graph replaces a message by one with the same id
const last = list => list[list.length - 1];

async function events(response, list, named) {
  response.writeHead(200, { "content-type": "text/event-stream" });
  const text = list.map(event => (named ? `event: ${event.type}\n` : "") + `data: ${JSON.stringify(event)}\n\n`).join("") + (named ? "" : "data: [DONE]\n\n");
  const bytes = Buffer.from(text);
  // Pieces of other sizes each time: parts of an event, and several at once. What a client does depends on how they are cut
  for (let at = 0, i = answered; at < bytes.length; i++) {
    const size = [11, 400, 3, 150, 1000, 1][i % 6];
    response.write(bytes.subarray(at, at += size));
    await wait(2);
  }
  response.end();
}

const json = (response, value, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(value)); };

async function openai(request, response) {
  const message = last(request.messages);
  const answers = message.role === "tool";
  const base = { id: `chatcmpl-${++answered}`, created: 1, model: request.model };
  const usage = { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 };
  const call = { id: "call_1", type: "function", function: { name: "add", arguments: '{"a":2,"b":3}' } };
  if (!request.stream) {
    const content = answers ? `The sum is ${message.content} ✓` : null;
    return json(response, { ...base, object: "chat.completion", usage, choices: [{ index: 0, finish_reason: answers ? "stop" : "tool_calls",
      message: { role: "assistant", content, ...(!answers && { tool_calls: [call] }) } }] });
  }
  const chunk = (delta, finish_reason = null) => ({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] });
  const deltas = answers
    ? ["The ", "sum is ", message.content, " ✓"].map(content => chunk({ content }))
    : [chunk({ tool_calls: [{ index: 0, ...call, function: { name: "add", arguments: "" } }] }), ...['{"a":', '2,"b"', ":3}"].map(piece => chunk({ tool_calls: [{ index: 0, function: { arguments: piece } }] }))];
  return events(response, [chunk({ role: "assistant", content: "" }), ...deltas, chunk({}, answers ? "stop" : "tool_calls"), { ...base, object: "chat.completion.chunk", choices: [], usage }], false);
}

async function anthropic(request, response) {
  const content = last(request.messages).content;
  const result = Array.isArray(content) && content.find(block => block.type === "tool_result");
  const text = result && `The sum is ${typeof result.content === "string" ? result.content : result.content[0].text} ✓`;
  const block = result ? { type: "text", text } : { type: "tool_use", id: "toolu_1", name: "add", input: { a: 2, b: 3 } };
  const message = { id: `msg_${++answered}`, type: "message", role: "assistant", model: request.model, stop_sequence: null };
  const stop_reason = result ? "end_turn" : "tool_use";
  if (!request.stream) return json(response, { ...message, content: [block], stop_reason, usage: { input_tokens: 7, output_tokens: 3 } });
  const pieces = result ? ["The ", "sum", text.slice(7)].map(piece => ({ type: "text_delta", text: piece })) : ['{"a":', '2,"b"', ":3}"].map(partial_json => ({ type: "input_json_delta", partial_json }));
  return events(response, [
    { type: "message_start", message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 7, output_tokens: 1 } } },
    { type: "content_block_start", index: 0, content_block: result ? { type: "text", text: "" } : { ...block, input: {} } },
    { type: "ping" },
    ...pieces.map(delta => ({ type: "content_block_delta", index: 0, delta })),
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 3 } },
    { type: "message_stop" },
  ], true);
}

/** An MCP server over streamable HTTP, without sessions; it answers with events */
function mcp(request, response) {
  if (request.id === undefined) { response.writeHead(202); return response.end(); }
  const results = {
    initialize: () => ({ protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } }),
    "tools/list": () => ({ tools: [{ name: "add", description: "Adds", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] } }] }),
    "tools/call": () => ({ content: [{ type: "text", text: String(request.params.arguments.a + request.params.arguments.b) }] }),
  };
  const answer = results[request.method];
  return events(response, [{ jsonrpc: "2.0", id: request.id, ...(answer ? { result: answer() } : { error: { code: -32601, message: "Method not found" } }) }], false);
}

const server = http.createServer(async (request, response) => {
  let body = "";
  for await (const piece of request) body += piece;
  if (request.method !== "POST") { response.writeHead(405); return response.end(); }
  const sent = JSON.parse(body);
  if (sent.model === "refused") return json(response, { error: { type: "authentication_error", code: "invalid_api_key", message: "The key is wrong" } }, 401);
  if (request.url.endsWith("/chat/completions")) return openai(sent, response);
  if (request.url.endsWith("/messages")) return anthropic(sent, response);
  if (request.url.endsWith("/mcp")) return mcp(sent, response);
  return json(response, { error: { message: "not found: " + request.url } }, 404);
});
server.listen(0, "127.0.0.1", () => fs.writeFileSync(process.argv[2], String(server.address().port)));
