import { CallbackManager } from "@langchain/core/callbacks/manager";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { HumanMessage } from "@langchain/core/messages";
class H extends BaseCallbackHandler {
  name = "h"; log; id;
  async handleLLMStart() { this.log.push(this.id + ":start"); }
  async handleLLMEnd() { this.log.push(this.id + ":end"); }
}
class HC extends H { name = "hc"; async handleChatModelStart() { this.log.push(this.id + ":chatstart"); } }
const serialized = { lc: 1, type: "constructor", id: ["test"], kwargs: {} };
async function run() {
  const log = [];
  const manager = new CallbackManager();
  const h = new H(), hc = new HC(); h.log = log; hc.log = log; h.id = "h"; hc.id = "hc"; manager.addHandler(h); manager.addHandler(hc);
  let tick = 0; let stop = false;
  (async () => { while (!stop) { await null; tick++; } })();
  const mark = (s) => log.push(s + "@" + tick);
  const cbs = await manager.handleChatModelStart(serialized, [[new HumanMessage("t")]]);
  mark("start-returned");
  const e = cbs[0].handleLLMEnd({ generations: [] });
  mark("end-called");
  await e;
  mark("end-returned");
  for (let i = 0; i < 8; i++) await null;
  mark("later");
  stop = true;
  console.log(log.join(" "));
}
run();
