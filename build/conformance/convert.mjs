// Turns the test files of @langchain/core into programs for the build image: TypeScript to JavaScript,
// `vitest` to the stand-in, and relative imports to the published files in `dist`, which mirror `src`.
//   node convert.mjs <typescript dir> <langchain-core/src dir> <npm project dir> [test file, relative to src]...
// Without test files it takes every *.test.ts (not *.int.test.ts). Writes _app/t/<n>.mjs and _app/index.json.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const [typescriptDir, srcDir, project, ...named] = process.argv.slice(2);
const ts = createRequire(import.meta.url)(typescriptDir);
const app = path.join(project, "node_modules", "_app");
const dist = path.join(project, "node_modules", "@langchain", "core", "dist");

function find(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? find(full) : /\.test\.ts$/.test(e.name) && !/\.int\.test\.ts$/.test(e.name) ? [full] : [];
  });
}
const files = (named.length > 0 ? named : find(srcDir).map(f => path.relative(srcDir, f).split(path.sep).join("/"))).sort();

fs.mkdirSync(path.join(app, "t"), { recursive: true });
fs.writeFileSync(path.join(app, "package.json"), '{ "name": "_app", "version": "0.0.0", "type": "module" }');
fs.copyFileSync(new URL("./shim.mjs", import.meta.url), path.join(app, "shim.mjs"));

const index = [];
files.forEach((file, n) => {
  const source = fs.readFileSync(path.join(srcDir, file), "utf-8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const unmapped = [];
  const body = js.replace(/(from\s+|import\s*\(\s*|import\s+)(["'])([^"']+)\2/g, (whole, lead, quote, specifier) => {
    if (specifier === "vitest") return `${lead}${quote}../shim.mjs${quote}`;
    if (!specifier.startsWith(".")) return whole;
    const wanted = path.resolve(path.dirname(path.join(srcDir, file)), specifier);
    const published = path.join(dist, path.relative(srcDir, wanted)).replace(/\.(ts|js)$/, ".js");
    if (!fs.existsSync(published)) { unmapped.push(specifier); return whole; }
    return `${lead}${quote}${path.relative(path.join(app, "t"), published).split(path.sep).join("/")}${quote}`;
  });
  if (unmapped.length > 0) { index.push({ n, file, status: "unmapped", why: unmapped.join(", ") }); return; }
  // The file's name goes in front of its tests; imports run first, so this is the first statement of the body
  const setFile = `import { setFile as __setFile } from "../shim.mjs";\n__setFile(${JSON.stringify(file)});\n`;
  fs.writeFileSync(path.join(app, "t", `${n}.mjs`), setFile + body);
  fs.writeFileSync(path.join(app, `one-${n}.mjs`), `import "./t/${n}.mjs";\nimport { run } from "./shim.mjs";\nrun();\n`);
  index.push({ n, file, status: "converted" });
});
fs.writeFileSync(path.join(app, "index.json"), JSON.stringify(index, null, 1));
console.log(`converted ${index.filter(i => i.status === "converted").length} of ${index.length}; unmapped: ${index.filter(i => i.status === "unmapped").length}`);
