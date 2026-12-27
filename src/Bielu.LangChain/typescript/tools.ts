// Tools written in C#, as LangChain tools.
import { ToolMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { RunnableLambda } from "@langchain/core/runnables";
import { z } from "zod";
import { hostError } from "./host.js";
import type { Host } from "./host.js";
import type { Listener } from "./listener.js";
import { isUnobserved } from "./unobserved.js";

/**
 * The tools of C#, as LangChain tools. definition.host is the position of the tool function in hosts, after the pair of each model.
 * C# binds and checks the arguments, so for a model in C# the schema accepts any. A model of a provider package sends the schema to
 * its service, so it gets the one of the C# tool (JSON Schema), or an object with no properties when the tool has none.
 */
export type ToolDefinition = { name: string; description: string; host: number; schema?: any };

export function makeTools(definitions: ToolDefinition[], hosts: any[], schemas = false, listener?: Listener): any[] {
  return definitions.map(definition => {
    // Looked up at each call, see reuse.ts
    const host: Host = (input, resolve, reject, callId) => hosts[definition.host](input, resolve, reject, callId);
    const run = (input: any, id: string | undefined) => new Promise<string>((resolve, reject) => host(JSON.stringify(input), (result, handedOver) => {
      // As LangChain does: without the id of a call the result is no message
      if (id && handedOver !== true) listener?.push?.({ type: "tool", content: result, tool_call_id: id });
      resolve(result);
    }, id => reject(hostError(id)), id && listener?.push !== undefined ? id : undefined));
    const made: any = tool(
      (input: any, config: any) => run(input, config?.toolCall?.id),
      { name: definition.name, description: definition.description, schema: schemas ? definition.schema ?? { type: "object", properties: {} } : z.any() } as any,
    );
    if (schemas) return made;
    // Without anyone to tell about the call and without a schema to check, the arguments go straight to C#
    const invoke = made.invoke.bind(made);
    made.invoke = async (call: any, config?: any) => {
      if (call?.type !== "tool_call" || config?.signal?.aborted || !isUnobserved(made, config)) return invoke(call, config);
      const content = await untilAborted(run(call.args, call.id), config.signal);
      if (!call.id) return content;
      return new ToolMessage({ status: "success", content, artifact: undefined, tool_call_id: call.id, name: made.name, metadata: undefined });
    };
    return made;
  });
}

/** The result of a tool, or the reason of the signal when that comes first */
function untilAborted(result: Promise<string>, signal?: AbortSignal): Promise<string> {
  if (signal === undefined) return result;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason instanceof Error ? signal.reason : new Error(typeof signal.reason === "string" ? signal.reason : "Aborted"));
    signal.addEventListener("abort", abort, { once: true });
    result.then(
      content => { signal.removeEventListener("abort", abort); resolve(content); },
      error => { signal.removeEventListener("abort", abort); reject(error); },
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
