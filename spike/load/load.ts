// Writes the linked dependency graph as an executable IL project. Run inside /work/tsclr.
import * as fs from "fs";
import * as path from "path";
import { compile, writeIl } from "./src/TsClr/compiler";

const [project, graphFile, out] = process.argv.slice(2);
const modules = path.join(project, "node_modules");
const relative = (file: string) => path.relative(modules, file).split(path.sep).join("/");
const graph = JSON.parse(fs.readFileSync(graphFile, "utf-8"));
/** A JSON file that a module requires (those of test tools do): compiled as a module that parses it */
const source = (file: string) => {
  const full = path.join(modules, file);
  if (!file.endsWith(".json")) return full;
  fs.writeFileSync(`${full}.cjs`, `module.exports = JSON.parse(${JSON.stringify(JSON.stringify(JSON.parse(fs.readFileSync(full, "utf-8"))))});`);
  return `${full}.cjs`;
};
const files: string[] = graph.order.filter((f: string) => /\.(js|mjs|cjs|json)$/.test(f)).map(source);
const key = (kind: string, from: string, specifier: string) => [kind, from, specifier].join("|");
const edges = new Map<string, string>(graph.edges.filter((e: any) => e.to)
  .map((e: any) => [key(e.kind, e.from, e.specifier), path.join(modules, e.to.endsWith(".json") ? `${e.to}.cjs` : e.to)]));

const result = compile({
  inputFiles: files, assemblyName: "Sdk", outputDir: out, packageName: "sdk", lowerAsync: true, keepModuleOrder: true, skipTypeDiagnostics: true,
  resolveImport: (specifier, importer, kind) => edges.get(key(kind, relative(importer), specifier)),
});
// A file that failed to lower is compiled as written, and behaves differently
const unlowered = result.diagnostics.filter(d => d.includes("lowering failed"));
if (unlowered.length > 0) throw new Error(unlowered.join(String.fromCharCode(10)));
writeIl(path.join(out, "Sdk.il"), result);
fs.writeFileSync(path.join(out, "tsclr.imports.json"), result.importsJson);
const bin = path.resolve("src/TsClr.Extensions.PackageShims/bin/Release/net11.0");
const references = ["TsClr.Runtime", "TsClr.Node", "TsClr.Extensions.PackageShims"]
  .map(n => `<Reference Include="${n}"><HintPath>${bin}/${n}.dll</HintPath></Reference>`).join("");
fs.writeFileSync(path.join(out, "Sdk.ilproj"),
  `<Project Sdk="Microsoft.NET.Sdk.IL"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net11.0</TargetFramework></PropertyGroup><ItemGroup>${references}</ItemGroup></Project>`);
fs.writeFileSync(path.join(out, "global.json"), JSON.stringify({ "msbuild-sdks": { "Microsoft.NET.Sdk.IL": "11.0.1" } }));
console.log(`modules: ${result.modules.length}`);
