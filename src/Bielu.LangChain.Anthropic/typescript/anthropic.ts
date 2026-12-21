// Compiled into LangChain.Anthropic.Compiled.dll, linked against the core. "./providers.js" is the module of the facade in the core.
import { ChatAnthropic } from "@langchain/anthropic";
import { registerProvider } from "./providers.js";

registerProvider("anthropic", (options: any) => new ChatAnthropic(options));
