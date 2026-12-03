// Copied into libs/langchain-core/src before compiling, so the import is relative.
import { PromptTemplate } from "./prompts/prompt.js";

async function main() {
  console.log("start");
  const prompt = PromptTemplate.fromTemplate("Tell me a {adjective} fact about {topic}.");
  console.log("variables:", prompt.inputVariables.join(","));
  console.log("formatted:", await prompt.format({ adjective: "short", topic: ".NET" }));
}

main().catch((e: any) => console.log("error:", String(e), e?.stack));
