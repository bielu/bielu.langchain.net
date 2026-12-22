// What the check does with a chat model: a whole answer, a streamed one, an agent with a tool, and an error
import { createAgent } from "langchain";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

export const base = () => `http://127.0.0.1:${process.env.CHECK_PORT}`;
export const add = tool(({ a, b }) => String(a + b), { name: "add", description: "Adds", schema: z.object({ a: z.number(), b: z.number() }) });

/** Runs the steps of a check, and says why they stopped: nothing waits for the promise of a compiled program */
export async function timed(name, steps) {
  const started = Date.now();
  try { await steps((what, value) => console.log(`${name} ${what}: ${JSON.stringify(value)}`)); } catch (error) { console.log(`${name} FAILED: ${error && error.stack}`); }
  console.error(`${name}: ${Date.now() - started} ms`);
}

export const check = (name, create) => timed(name, async say => {
  const bound = create("fake").bindTools([add]);
  const answer = await bound.invoke("2 + 3?");
  say("calls", answer.tool_calls);
  say("usage", answer.usage_metadata);
  let whole;
  for await (const chunk of await bound.stream("2 + 3?")) whole = whole ? whole.concat(chunk) : chunk;
  say("streamed calls", whole.tool_calls);
  await agent(say, create("fake"), [add]);
  try { await create("refused").invoke("hi"); } catch (error) { say("error", [error.status, error.lc_error_code, error.message.split("\n")[0]]); }
});

async function agent(say, model, tools) {
  const made = createAgent({ model, tools });
  const { messages } = await made.invoke({ messages: [{ role: "user", content: "2 + 3?" }] });
  say("agent", messages.map(m => [m.type, m.text]));
  const tokens = [];
  for await (const [message] of await made.stream({ messages: [{ role: "user", content: "2 + 3?" }] }, { streamMode: "messages" })) if (message.type === "ai" && message.text) tokens.push(message.text);
  say("agent streams", tokens);
}
