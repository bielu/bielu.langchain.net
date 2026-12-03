// Compiles app.ts together with the @langchain/core files it needs, dependencies first.
// Runs inside the TsClr checkout:  ts-node build.ts <langchain-core/src> <out dir>
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";
import { compile } from "./src/TsClr/compiler";

const [root, outDir] = process.argv.slice(2);
const ordered: string[] = [];
const seen = new Set<string>();
const external = new Set<string>();

function visit(file: string): void {
  if (seen.has(file)) return; // also breaks import cycles
  seen.add(file);
  // Transpiling drops type-only imports, leaving the ones needed at run time
  const js = ts.transpileModule(fs.readFileSync(file, "utf-8"), {
    compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext },
  }).outputText;
  for (const { fileName: specifier } of ts.preProcessFile(js, true, true).importedFiles) {
    if (!specifier.startsWith(".")) { external.add(specifier); continue; }
    const base = path.resolve(path.dirname(file), specifier.replace(/\.js$/, ""));
    const target = [base + ".ts", path.join(base, "index.ts")].find(f => fs.existsSync(f));
    if (!target) throw new Error(`${file}: cannot resolve ${specifier}`);
    visit(target);
  }
  ordered.push(file);
}

visit(path.join(root, "app.ts"));
console.log(`modules: ${ordered.length}`);
console.log(`not compiled (npm dependencies): ${[...external].sort().join(", ") || "none"}`);

const result = compile({ inputFiles: ordered, assemblyName: "HumanMessage", outputDir: outDir, packageName: "core", lowerAsync: true });
for (const d of result.diagnostics.filter(d => d.includes("lowering failed"))) console.log(d);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "HumanMessage.il"), result.il);
fs.writeFileSync(path.join(outDir, "tsclr.imports.json"), result.importsJson);

const bin = path.resolve("src/TsClr.Extensions.PackageShims/bin/Debug/net10.0");
const references = ["TsClr.Runtime", "TsClr.Node", "TsClr.Extensions.PackageShims"]
  .map(n => `<Reference Include="${n}"><HintPath>${bin}/${n}.dll</HintPath></Reference>`).join("");
fs.writeFileSync(path.join(outDir, "HumanMessage.ilproj"),
  `<Project Sdk="Microsoft.NET.Sdk.IL"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup>${references}</ItemGroup></Project>`);
fs.writeFileSync(path.join(outDir, "global.json"), JSON.stringify({ "msbuild-sdks": { "Microsoft.NET.Sdk.IL": "10.0.0-rc.1.25451.107" } }));
