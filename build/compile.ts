// Compiles an entry module together with the @langchain/core files it needs,
// dependencies first, and writes an IL project.
// Runs inside the TsClr checkout:  ts-node compile.ts <entry.ts> <out dir> <assembly> <Library|Exe>
import * as fs from "fs";
import * as path from "path";
import * as ts from "typescript";
import { compile } from "./src/TsClr/compiler";

const [entry, outDir, assemblyName, outputType] = process.argv.slice(2);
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
    // LangChain vendors a few plain JavaScript modules
    const target = [base + ".ts", path.join(base, "index.ts"), base + ".js", path.join(base, "index.js")]
      .find(f => fs.existsSync(f));
    if (!target) throw new Error(`${file}: cannot resolve ${specifier}`);
    visit(target);
  }
  ordered.push(file);
}

visit(path.resolve(entry));
console.log(`modules: ${ordered.length}`);
console.log(`not compiled (npm dependencies): ${[...external].sort().join(", ") || "none"}`);

const result = compile({ inputFiles: ordered, assemblyName, outputDir: outDir, packageName: "core", lowerAsync: true, keepModuleOrder: true });
const failed = result.diagnostics.filter(d => d.includes("lowering failed"));
if (failed.length > 0) throw new Error(failed.join("\n"));

// The compiler writes a comment where it cannot emit something and carries on,
// which would give a library that runs and does the wrong thing
const skipped = [...new Set([...result.il.matchAll(/\/\/ TODO(?: expression)?: (\w+)/g)].map(m => m[1]))];
if (skipped.length > 0) throw new Error(`the compiler left out code: ${skipped.join(", ")}`);

fs.mkdirSync(outDir, { recursive: true });
// A library has no entry point of its own; the host calls TsClr.EntryPoint
const il = outputType === "Library" ? result.il.replace(/^\s*\.entrypoint\s*$/m, "") : result.il;
fs.writeFileSync(path.join(outDir, `${assemblyName}.il`), il);
fs.writeFileSync(path.join(outDir, "tsclr.imports.json"), result.importsJson);

const bin = path.resolve("src/TsClr.Extensions.PackageShims/bin/Release/net10.0");
const references = ["TsClr.Runtime", "TsClr.Node", "TsClr.Extensions.PackageShims"]
  .map(n => `<Reference Include="${n}"><HintPath>${bin}/${n}.dll</HintPath></Reference>`).join("");
fs.writeFileSync(path.join(outDir, `${assemblyName}.ilproj`),
  `<Project Sdk="Microsoft.NET.Sdk.IL"><PropertyGroup><OutputType>${outputType}</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup>${references}</ItemGroup></Project>`);
fs.writeFileSync(path.join(outDir, "global.json"), JSON.stringify({ "msbuild-sdks": { "Microsoft.NET.Sdk.IL": "10.0.0-rc.1.25451.107" } }));
