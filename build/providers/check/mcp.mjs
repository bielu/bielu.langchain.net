import { MultiServerMCPClient } from "@langchain/mcp-adapters";
import { base, timed } from "./steps.mjs";

export const run = () => timed("mcp", async say => {
  const client = new MultiServerMCPClient({ fake: { transport: "http", url: base() + "/mcp" } });
  const tools = await client.getTools();
  say("tools", tools.map(t => [t.name, t.description]));
  say("call", await tools[0].invoke({ a: 2, b: 3 }));
  await client.close();
});
