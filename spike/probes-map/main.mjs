import { z } from "zod/v4";
import { z as z3 } from "zod/v3";
async function run() {
  try { await z.object({ location: z.string() }).parseAsync({ location: 8 }); } catch (e) { console.log("v4", e.constructor.name, JSON.stringify(e.message).slice(0, 120), Object.keys(e).join(","), Object.getOwnPropertyNames(e).join(",")); }
  try { z.object({ location: z.string() }).parse({ location: 8 }); } catch (e) { console.log("v4 sync", JSON.stringify(e.message).slice(0, 120)); }
  try { z3.object({ location: z3.string() }).parse({ location: 8 }); } catch (e) { console.log("v3", e.constructor.name, JSON.stringify(e.message).slice(0, 120)); }
}
run();
