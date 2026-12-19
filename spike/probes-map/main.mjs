import { CallbackManager } from "@langchain/core/callbacks/manager";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { HumanMessage } from "@langchain/core/messages";
let n = 0;
class Fake extends BaseCallbackHandler {
  name = `fake-${n++}`;
  starts = 0; ends = 0; errors = 0; llmStarts = 0; llmEnds = 0; chatModelStarts = 0;
  async handleLLMStart() { this.starts += 1; this.llmStarts += 1; }
  async handleLLMEnd() { this.ends += 1; this.llmEnds += 1; }
  async handleLLMError() { this.errors += 1; }
  async handleLLMNewToken() { }
  async handleChainStart() { this.starts += 1; }
  async handleChainEnd() { this.ends += 1; }
  async handleChainError() { this.errors += 1; }
  async handleToolStart() { this.starts += 1; }
  async handleToolEnd() { this.ends += 1; }
  async handleToolError() { this.errors += 1; }
  async handleText() { }
  async handleAgentAction() { }
  async handleAgentEnd() { }
  async handleRetrieverStart() { this.starts += 1; }
  async handleRetrieverEnd() { this.ends += 1; }
  async handleRetrieverError() { this.errors += 1; }
}
class FakeChat extends Fake { async handleChatModelStart() { this.starts += 1; this.chatModelStarts += 1; } }
const serialized = { lc: 1, type: "constructor", id: ["test"], kwargs: {} };
async function one(label) {
  const manager = new CallbackManager();
  const h1 = new Fake(), h2 = new FakeChat();
  manager.addHandler(h1); manager.addHandler(h2);
  console.log("s1");
  const llmCbs = await manager.handleChatModelStart(serialized, [[new HumanMessage("test")]]);
  console.log("s2", llmCbs.length);
  await Promise.all(llmCbs.map(async (c) => { await c.handleLLMEnd({ generations: [] }); console.log("s3"); }));
  console.log("s4");
  console.log(label, "h1", h1.llmStarts, h1.starts, h1.ends, h1.llmEnds, "h2", h2.llmStarts, h2.chatModelStarts, h2.starts, h2.ends, h2.llmEnds);
}
async function first() {
  const manager = new CallbackManager();
  const a = new Fake(), b = new Fake(); manager.addHandler(a); manager.addHandler(b);
  const llmCbs = await manager.handleLLMStart(serialized, ["test"]);
  await Promise.all(llmCbs.map(async (c) => { await c.handleLLMEnd({ generations: [] }); await c.handleLLMNewToken("t"); await c.handleLLMError(new Error("t")); }));
  const chainCb = await manager.handleChainStart(serialized, { test: "test" });
  await chainCb.handleChainEnd({}); await chainCb.handleChainError(new Error("t"));
  const toolCb = await manager.handleToolStart(serialized, "test"); await toolCb.handleToolEnd("t"); await toolCb.handleToolError(new Error("t"));
  await chainCb.handleText("t"); await chainCb.handleAgentAction({ tool: "t", toolInput: "t", log: "t" }); await chainCb.handleAgentEnd({ returnValues: {}, log: "t" });
  const r = await manager.handleRetrieverStart(serialized, "test"); await r.handleRetrieverEnd([]); await r.handleRetrieverError(new Error("t"));
  await new Promise((res) => setTimeout(res, 100));
}
async function run() {
  console.log("begin");
  await one("cold");
  console.log("first...");
  await first();
  console.log("first done");
  await one("after-first");
  await one("again");
}
run();
