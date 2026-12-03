// Copied into libs/langchain-core/src before compiling, so the import is relative.
import { HumanMessage } from "./messages/human.js";

console.log("start");
const message = new HumanMessage("hello from .NET");
console.log("type:", message.type);
console.log("content:", message.content);
console.log("text:", message.text);
