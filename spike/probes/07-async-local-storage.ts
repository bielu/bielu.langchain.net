import { AsyncLocalStorage } from "node:async_hooks";
const s = new AsyncLocalStorage<string>();
s.run("ctx", async () => { await null; console.log(s.getStore()); });
