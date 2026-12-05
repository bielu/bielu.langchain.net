// Compiles the whole graph as one assembly and reports the cost. Run inside /work/tsclr.
import * as fs from "fs";
import * as path from "path";
import { compile } from "./src/TsClr/compiler";

const files = JSON.parse(fs.readFileSync("/tmp/graph.json", "utf-8")).order
  .filter((f: string) => /\.(js|mjs|cjs)$/.test(f))
  .map((f: string) => path.join("/tmp/sdk/node_modules", f));
const started = Date.now();
const result = compile({ inputFiles: files, assemblyName: "All", outputDir: "/tmp/one", packageName: "sdk", lowerAsync: true, keepModuleOrder: true });
const todos = [...result.il.matchAll(/\/\/ TODO(?: expression)?: (\w+)/g)].length;
// ilasm would succeed even if the compiler had dropped a module, so check here
const lost = result.diagnostics.filter(d => d.includes("Cannot find source file") || d.includes("lowering failed"));
console.log(`modules compiled ${result.modules.length}, missing or failed ${lost.length}`);
if (result.modules.length !== files.length || lost.length > 0) throw new Error(lost.join("\n") || "modules missing");
fs.mkdirSync("/tmp/one", { recursive: true });
fs.writeFileSync("/tmp/one/All.il", result.il);
console.log(`files ${files.length}, compile ${(Date.now() - started) / 1000}s, IL ${(result.il.length / 1e6).toFixed(0)} MB, heap+rss ${(process.memoryUsage().rss / 1e9).toFixed(1)} GB, skipped ${todos}`);
