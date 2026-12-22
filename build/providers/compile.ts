// Compiles a provider as an assembly of its own, linked against LangChain.Core.Compiled.dll. Run inside /work/tsclr:
//   node -r ./src/TsClr/register.cjs compile.ts <npm project dir> <graph.json of the core DLL> <graph.json with the provider> <assembly name> <out dir>
// The core modules are read again, for what they export, but not emitted.
import * as fs from "fs";
import * as path from "path";
import { compile, writeIl } from "./src/TsClr/compiler";

const [project, coreGraph, providerGraph, assemblyName, out] = process.argv.slice(2);
const modules = path.join(project, "node_modules");
const relative = (file: string) => path.relative(modules, file).split(path.sep).join("/");
const read = (file: string) => JSON.parse(fs.readFileSync(file, "utf-8"));
const scripts = (graph: any): string[] => graph.order.filter((f: string) => /\.(js|mjs|cjs)$/.test(f)).map((f: string) => path.join(modules, f));
const core = scripts(read(coreGraph)), graph = read(providerGraph);
const inCore = new Set(core);
const key = (kind: string, from: string, specifier: string) => [kind, from, specifier].join("|");
const edges = new Map<string, string>([...read(coreGraph).edges, ...graph.edges].filter((e: any) => e.to)
  .map((e: any) => [key(e.kind, e.from, e.specifier), path.join(modules, e.to)]));

const result = compile({
  // The core files come first and in their own order: that order is part of how modules are named
  inputFiles: [...core, ...scripts(graph).filter(f => !inCore.has(f))],
  linked: { assemblyName: "LangChain.Core.Compiled", files: inCore },
  assemblyName, outputDir: out, packageName: "sdk", lowerAsync: true, keepModuleOrder: true, skipTypeDiagnostics: true,
  resolveImport: (specifier, importer, kind) => edges.get(key(kind, relative(importer), specifier)),
});
const unlowered = result.diagnostics.filter(d => d.includes("lowering failed"));
if (unlowered.length > 0) throw new Error(unlowered.join("\n"));
for (const missing of result.diagnostics.filter(d => d.includes("has no export"))) console.log("   " + missing);
writeIl(path.join(out, assemblyName + ".il"), result);
console.log(`modules: ${result.modules.length - core.length}, linked: ${core.length}`);
