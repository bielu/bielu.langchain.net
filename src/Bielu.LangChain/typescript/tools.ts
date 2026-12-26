// Tools written in C#, as LangChain tools.
import { tool } from "@langchain/core/tools";
import { RunnableLambda } from "@langchain/core/runnables";
import { z } from "zod";
import { hostError } from "./host.js";
import type { Host } from "./host.js";
import type { Listener } from "./listener.js";


/**
 * The tools of C#, as LangChain tools. definition.host is the position of the tool function in hosts, after the pair of each model.
 * C# binds and checks the arguments, so for a model in C# the schema accepts any. A model of a provider package sends the schema to
 * its service, so it gets the one of the C# tool (JSON Schema), or an object with no properties when the tool has none.
 */
export type ToolDefinition = { name: string; description: string; host: number; schema?: any };

export function makeTools(definitions: ToolDefinition[], hosts: any[], schemas = false, listener?: Listener): any[] {
  return definitions.map(definition => {
    // Looked up at each call, see reuse.ts
    const host: Host = (input, resolve, reject) => hosts[definition.host](input, resolve, reject);
    return tool(
      (input: any, config: any) => new Promise<string>((resolve, reject) => host(JSON.stringify(input), result => {
        const id = config?.toolCall?.id;
        // As LangChain does: without the id of a call the result is no message
        if (id) listener?.push?.({ type: "tool", content: result, tool_call_id: id });
        resolve(result);
      }, id => reject(hostError(id)))),
      { name: definition.name, description: definition.description, schema: schemas ? definition.schema ?? { type: "object", properties: {} } : z.any() } as any,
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
