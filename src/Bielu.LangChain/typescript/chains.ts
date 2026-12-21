// A chain as C# describes it, built from named pieces.
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { HostChatModel } from "./models.js";
import { buildAgent } from "./agents.js";
import { buildTools, makeTools } from "./tools.js";
import type { ToolDefinition } from "./tools.js";
import { providerModel } from "./providers.js";

/**
 * One step of a chain, as C# describes it. hosts holds a (host, streamHost) pair for each model. A model of a provider package
 * names the provider and its options instead, and LangChain itself asks the service; its tools are declared with their schemas.
 */
export interface Step {
  kind: string;
  template?: string;
  model?: number;
  provider?: string;
  options?: any;
  steps?: Step[];
  tools?: ToolDefinition[];
}

export function build(step: Step, hosts: any[]): any {
  switch (step.kind) {
    case "prompt":
      return PromptTemplate.fromTemplate(step.template as string);
    case "model": {
      if (step.provider == null) return new HostChatModel(hosts[(step.model as number) * 2], hosts[(step.model as number) * 2 + 1]);
      const model = providerModel(step.provider, step.options);
      return step.tools && step.tools.length > 0 ? model.bindTools(makeTools(step.tools, hosts, true)) : model;
    }
    case "agent":
      return buildAgent(build({ kind: "model", model: step.model, provider: step.provider, options: step.options }, hosts), step.tools as ToolDefinition[], hosts, step.provider != null);
    case "tools":
      return buildTools(step.tools as ToolDefinition[], hosts);
    case "stringParser":
      return new StringOutputParser();
    case "sequence": {
      const steps = step.steps as Step[];
      let chain = build(steps[0], hosts);
      for (let i = 1; i < steps.length; i++) chain = chain.pipe(build(steps[i], hosts));
      return chain;
    }
    default:
      throw new Error("Unknown chain step: " + step.kind);
  }
}

