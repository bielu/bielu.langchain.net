// A chain as C# describes it, built from named pieces.
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { HostChatModel } from "./models.js";
import { buildAgent } from "./agents.js";
import { buildTools } from "./tools.js";

/** One step of a chain, as C# describes it. hosts holds a (host, streamHost) pair for each model. */
export interface Step {
  kind: string;
  template?: string;
  model?: number;
  steps?: Step[];
  tools?: { name: string; description: string; host: number }[];
}

export function build(step: Step, hosts: any[]): any {
  switch (step.kind) {
    case "prompt":
      return PromptTemplate.fromTemplate(step.template as string);
    case "model":
      return new HostChatModel(hosts[(step.model as number) * 2], hosts[(step.model as number) * 2 + 1]);
    case "agent":
      return buildAgent(build({ kind: "model", model: step.model }, hosts), step.tools as any[], hosts);
    case "tools":
      return buildTools(step.tools as { name: string; description: string; host: number }[], hosts);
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

