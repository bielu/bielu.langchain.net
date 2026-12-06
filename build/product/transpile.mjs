// Turns the TypeScript facade into the JavaScript module that is compiled with the SDK.
//   node transpile.mjs <typescript dir> <facade.ts> <out file>
import fs from "node:fs";
import { createRequire } from "node:module";
const [typescriptDir, input, output] = process.argv.slice(2);
const ts = createRequire(import.meta.url)(typescriptDir);
const { outputText } = ts.transpileModule(fs.readFileSync(input, "utf-8"), {
  compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext },
});
fs.writeFileSync(output, outputText);
