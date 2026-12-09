// Turns the TypeScript facade into the JavaScript modules that are compiled with the SDK.
//   node transpile.mjs <typescript dir> <entry.ts> <out file for the entry>
// Every other .ts file next to the entry is written beside the output as <name>.mjs,
// and the relative imports ("./name.js") are pointed at those.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const [typescriptDir, entry, output] = process.argv.slice(2);
const ts = createRequire(import.meta.url)(typescriptDir);
const sourceDir = path.dirname(entry);
for (const name of fs.readdirSync(sourceDir).filter(n => n.endsWith(".ts"))) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(sourceDir, name), "utf-8"), {
    compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext },
  });
  const target = path.join(path.dirname(output), path.join(sourceDir, name) === entry ? path.basename(output) : name.replace(/\.ts$/, ".mjs"));
  fs.writeFileSync(target, outputText.replace(/((?:from|import)\s+")(\.\/[\w-]+)\.js(")/g, "$1$2.mjs$3"));
}
