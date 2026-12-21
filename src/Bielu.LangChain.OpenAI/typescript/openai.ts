// Compiled into LangChain.OpenAI.Compiled.dll, linked against the core. "./providers.js" is the module of the facade in the core.
import { ChatOpenAI } from "@langchain/openai";
import { registerProvider } from "./providers.js";

registerProvider("openai", (options: any) => new ChatOpenAI(options));
