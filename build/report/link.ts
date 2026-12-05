// Compiles the dependency graph as one assembly with imports linked across packages,
// and appends what did and did not link to the graph report.
// Runs inside the TsClr checkout:
//   node -r ts-node/register/transpile-only link.ts <npm project dir> <ilasm> <graph.json> <report.md>
import { execFileSync } from "child_process";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { isBuiltin } from "module";
import { compile } from "./src/TsClr/compiler";

const [project, ilasm, graphFile, reportFile] = process.argv.slice(2);
const modules = path.join(project, "node_modules");
const relative = (file: string) => path.relative(modules, file).split(path.sep).join("/");
const graph = JSON.parse(fs.readFileSync(graphFile, "utf-8"));

const files: string[] = graph.order.filter((f: string) => /\.(js|mjs|cjs)$/.test(f)).map((f: string) => path.join(modules, f));
// The same specifier can mean different files by importer, and by import or require
const edges = new Map<string, string>(graph.edges.filter((e: any) => e.kind !== "dynamic")
  .map((e: any) => [`${e.kind}\0${e.from}\0${e.specifier}`, path.join(modules, e.to)]));
const requireEdges = graph.edges.filter((e: any) => e.kind === "require");

const out = fs.mkdtempSync(path.join(os.tmpdir(), "link-"));
const result = compile({
  inputFiles: files, assemblyName: "Sdk", outputDir: out, packageName: "sdk", lowerAsync: true,
  keepModuleOrder: true, // the graph lists dependencies first, as Node would run them
  resolveImport: (specifier, importer, kind) => edges.get(`${kind}\0${relative(importer)}\0${specifier}`),
});

// ilasm would succeed even if the compiler had dropped a module
const lost = result.diagnostics.filter(d => d.includes("Cannot find source file") || d.includes("lowering failed"));
if (result.modules.length !== files.length || lost.length > 0) {
  throw new Error(`compiled ${result.modules.length} of ${files.length} modules\n${lost.join("\n")}`);
}

const imports = result.modules.flatMap(m => m.imports.map(i => ({ from: relative(m.fileName), ...i })));
const bound = imports.filter(i => i.target);
const unbound = imports.filter(i => !i.target && !isBuiltin(i.source));
const required = result.modules.reduce((sum, m) => sum + (m.requires?.size ?? 0), 0);
const missing =result.diagnostics.filter(d => / has no export /.test(d)).map(d => d.replace(`${modules}/`, ""));
const skipped = [...result.il.matchAll(/\/\/ TODO(?: expression)?: (\w+)/g)].length;

const source = path.join(out, "Sdk.il");
fs.writeFileSync(source, result.il);
let assembled = "yes";
try {
  execFileSync(ilasm, ["-dll", "-quiet", `-output=${path.join(out, "Sdk.dll")}`, source], { stdio: "pipe", maxBuffer: 64 << 20 });
} catch (err: any) {
  assembled = "**no**";
  console.log(String(err.stdout).split("\n").filter(l => /error/i.test(l)).slice(0, 10).join("\n"));
}
fs.rmSync(out, { recursive: true, force: true });

const code = (text: string) => "`" + text.replace(/`/g, "'") + "`";
const list = (items: string[]) => items.length ? [...new Set(items)].sort().map(i => `- ${i}`) : ["None."];

fs.appendFileSync(reportFile, [
  "",
  "## Linked as one assembly",
  "",
  "**Linking is not running.** Nothing here has been loaded.",
  "",
  "| Measure | Result |",
  "| --- | --- |",
  `| Modules compiled | ${result.modules.length} of ${files.length} |`,
  `| \`import\` and \`export from\` bound to a module | ${bound.length} |`,
  `| Left unbound, built-ins aside | ${unbound.length} |`,
  `| \`require()\` bound to a module | ${required} of ${requireEdges.length} |`,
  `| Imported names the target does not export | ${missing.length} |`,
  `| Constructs the compiler skipped | ${skipped} |`,
  `| Assembles | ${assembled} |`,
  "",
  "### Unbound",
  "",
  ...list(unbound.map(i => `${code(i.source)} from ${code(i.from)}`)),
  "",
  "### Missing exports",
  "",
  ...list(missing.map(code)),
  "",
].join("\n"));

console.log(`link: ${bound.length} bound, ${unbound.length} unbound, ${required}/${requireEdges.length} required, ${missing.length} missing, assembles ${assembled}`);
