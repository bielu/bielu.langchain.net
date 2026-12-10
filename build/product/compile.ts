// Compiles the linked dependency graph and the facade as a library. Run inside /work/tsclr:
//   ts-node compile.ts <npm project dir> <graph.json> <out dir>
import * as fs from "fs";
import * as path from "path";
import { compile, writeIl } from "./src/TsClr/compiler";

const [project, graphFile, out] = process.argv.slice(2);
const modules = path.join(project, "node_modules");
const relative = (file: string) => path.relative(modules, file).split(path.sep).join("/");
const graph = JSON.parse(fs.readFileSync(graphFile, "utf-8"));
const files: string[] = graph.order.filter((f: string) => /\.(js|mjs|cjs)$/.test(f)).map((f: string) => path.join(modules, f));
const key = (kind: string, from: string, specifier: string) => [kind, from, specifier].join("|");
const edges = new Map<string, string>(graph.edges.filter((e: any) => e.kind !== "dynamic")
  .map((e: any) => [key(e.kind, e.from, e.specifier), path.join(modules, e.to)]));

const result = compile({
  inputFiles: files, assemblyName: "LangChain.Core.Compiled", outputDir: out, packageName: "sdk", lowerAsync: true, keepModuleOrder: true, skipTypeDiagnostics: true,
  resolveImport: (specifier, importer, kind) => edges.get(key(kind, relative(importer), specifier)),
});
// A file that failed to lower is compiled as written, and behaves differently
const unlowered = result.diagnostics.filter(d => d.includes("lowering failed"));
if (unlowered.length > 0) throw new Error(unlowered.join("\n"));
// The compiler writes a comment where it cannot emit something and carries on,
// which would give a library that runs and does the wrong thing
const skipped = [...new Set(result.ilLines.flatMap(line => [...line.matchAll(/\/\/ TODO(?: expression)?: (\w+)/g)].map(m => m[1])))];
if (skipped.length > 0) throw new Error(`the compiler left out code: ${skipped.join(", ")}`);

writeIl(path.join(out, "LangChain.Core.Compiled.il"), result);
fs.writeFileSync(path.join(out, "tsclr.imports.json"), result.importsJson);
const bin = path.resolve("src/TsClr.Extensions.PackageShims/bin/Release/net10.0");
const references = ["TsClr.Runtime", "TsClr.Node", "TsClr.Extensions.PackageShims"]
  .map(n => `<Reference Include="${n}"><HintPath>${bin}/${n}.dll</HintPath></Reference>`).join("");
fs.writeFileSync(path.join(out, "LangChain.Core.Compiled.ilproj"),
  `<Project Sdk="Microsoft.NET.Sdk.IL"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup>${references}</ItemGroup></Project>`);
fs.writeFileSync(path.join(out, "global.json"), JSON.stringify({ "msbuild-sdks": { "Microsoft.NET.Sdk.IL": "10.0.0-rc.1.25451.107" } }));
console.log(`modules: ${result.modules.length}`);
console.log(`facade: ${result.modules.map((m: any) => m.name ?? m.className ?? JSON.stringify(m)).filter((n: string) => /_app/.test(n)).join(", ")}`);
