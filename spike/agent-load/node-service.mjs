// The /chat endpoint of Bielu.LangChain.ApiService with LangChain.js itself, for comparison
import http from "node:http";
import { createAgent, tool } from "langchain";
import { ChatOllama } from "@langchain/ollama";
import { z } from "zod";
const tools = [
  tool(({ a, b }) => String(a + b), { name: "add", description: "Adds two numbers a and b and returns the sum.", schema: z.object({ a: z.number(), b: z.number() }) }),
  tool(() => new Date().toISOString(), { name: "get_current_time", description: "Gets the current date and time.", schema: z.object({ timeZone: z.string().optional() }) }),
];
const instructions = "You are a helpful assistant. Use a tool when it helps you answer, and answer briefly.";
const model = new ChatOllama({ baseUrl: process.env.OLLAMA, model: process.env.MODEL ?? "qwen2.5:1.5b" });
http.createServer(async (request, response) => {
  if (request.method === "GET") return response.end("ok");
  let body = "";
  for await (const part of request) body += part;
  const { messages } = JSON.parse(body);
  const agent = createAgent({ model, tools }); // per request, as the C# service does
  response.setHeader("content-type", "application/json");
  response.write("[");
  let count = 0;
  for await (const [message] of await agent.stream({ messages: [{ role: "system", content: instructions }, ...messages] }, { streamMode: "messages" }))
    response.write((count++ ? "," : "") + JSON.stringify({ type: message.type, content: message.content, toolCalls: message.tool_calls }));
  response.end("]");
}).listen(+process.env.PORT);
