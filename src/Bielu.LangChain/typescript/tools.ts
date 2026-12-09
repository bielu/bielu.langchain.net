// Tools written in C#, as LangChain tools.
import { tool } from "@langchain/core/tools";
import { RunnableLambda } from "@langchain/core/runnables";
import { z } from "zod";
import { hostError } from "./host.js";
import type { Host } from "./host.js";


/** The tools of C#, as LangChain tools. C# binds and checks the arguments, so the schema here accepts any. definition.host is the position of the tool function in hosts, after the pair of each model. */
export type ToolDefinition = { name: string; description: string; host: number };

export function makeTools(definitions: ToolDefinition[], hosts: any[]): any[] {
  return definitions.map(definition => {
    const host: Host = hosts[definition.host];
    return tool(
      (input: any) => new Promise<string>((resolve, reject) => host(JSON.stringify(input), resolve, id => reject(hostError(id)))),
      { name: definition.name, description: definition.description, schema: z.any() } as any,
    );
  });
}

/** Runs the tool calls of a message, as the step that follows a model */
export function buildTools(definitions: ToolDefinition[], hosts: any[]): any {
  const byName: { [name: string]: any } = {};
  for (const made of makeTools(definitions, hosts)) byName[made.name] = made;
  return RunnableLambda.from(async (message: any) => {
    const calls = message.tool_calls || message.toolCalls || [];
    const results = [];
    for (const call of calls) {
      const found = byName[call.name];
      if (!found) throw new Error("No tool is named " + call.name);
      results.push(await found.invoke({ id: call.id, name: call.name, args: call.args, type: "tool_call" }));
    }
    return results;
  });
}
