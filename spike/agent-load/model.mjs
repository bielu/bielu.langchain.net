// A stand-in for Ollama with fixed timing: it asks for the add tool once when the question is about adding, and then answers.
// FIRST_MS is the wait before the first token, TOKEN_MS that between two tokens.
import http from "node:http";
const first = +(process.env.FIRST_MS ?? 0), between = +(process.env.TOKEN_MS ?? 0), tokens = +(process.env.TOKENS ?? 30);
const wait = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : undefined);
http.createServer(async (request, response) => {
  let body = "";
  for await (const part of request) body += part;
  if (!request.url.startsWith("/api/chat")) return response.end("{}");
  const { model, messages, stream } = JSON.parse(body);
  const reply = (message, done) => JSON.stringify({ model, created_at: new Date().toISOString(), message: { role: "assistant", content: "", ...message }, done, ...(done && { done_reason: "stop" }) }) + "\n";
  const last = messages.at(-1);
  response.setHeader("content-type", "application/x-ndjson");
  await wait(first);
  if (last.role !== "tool" && /add/i.test(last.content)) {
    response.write(reply({ tool_calls: [{ function: { name: "add", arguments: { a: 17, b: 25 } } }] }, !stream));
    if (stream) response.write(reply({}, true));
    return response.end();
  }
  const words = Array.from({ length: tokens }, (_, i) => ` w${i}`);
  if (!stream) return response.end(reply({ content: words.join("") }, true));
  for (const word of words) {
    response.write(reply({ content: word }, false));
    await wait(between);
  }
  response.end(reply({}, true));
}).listen(11434, "0.0.0.0");
