// Turns the test files of a package (see packages.mjs) into programs for the build image: TypeScript to JavaScript,
// `vitest` to the stand-in, and relative imports to the published files in `dist`, which mirror `src`.
//   node convert.mjs <typescript dir> <package> <npm project dir> [test file, relative to src]...
// Without test files it takes every *.test.ts (not *.int.test.ts). Writes _app/t/<n>.mjs and _app/index.json.
// Helper files of the tests, which are not published, are converted too, to _app/h.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { packages } from "./packages.mjs";
import { exportRestorer } from "./restore-exports.mjs";

const [typescriptDir, packageName, project, ...named] = process.argv.slice(2);
const ts = createRequire(import.meta.url)(typescriptDir);
const suite = packages[packageName];
if (!suite) throw new Error(`unknown package ${packageName}; known: ${Object.keys(packages).join(", ")}`);
const srcDir = path.join(process.env.SOURCES || "/work", suite.src);
const app = path.join(project, "node_modules", "_app");
const dist = path.join(project, "node_modules", ...suite.name.split("/"), "dist");

function find(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? find(full) : /\.test\.ts$/.test(e.name) && !/\.int\.test\.ts$/.test(e.name) ? [full] : [];
  });
}
const files = (named.length > 0 ? named : find(srcDir).map(f => path.relative(srcDir, f).split(path.sep).join("/"))).sort();

fs.mkdirSync(path.join(app, "t"), { recursive: true });
fs.mkdirSync(path.join(app, "h"), { recursive: true });
fs.writeFileSync(path.join(app, "package.json"), '{ "name": "_app", "version": "0.0.0", "type": "module" }');
fs.copyFileSync(new URL("./shim.mjs", import.meta.url), path.join(app, "shim.mjs"));

// Packages that only the tests use and that cannot be compiled (native code): constructing one is a gap
const absent = { "@langchain/langgraph-checkpoint-sqlite": ["SqliteSaver"] };
for (const [name, exported] of Object.entries(absent)) {
  fs.writeFileSync(path.join(app, `${path.basename(name)}.mjs`), `import { Gap } from "./shim.mjs";\n` + exported.map(e =>
    `export class ${e} { constructor() { throw new Gap("${name}"); } static fromConnString() { throw new Gap("${name}"); } }\n`).join(""));
}

const exportsOf = exportRestorer(ts, srcDir, dist);

/** TypeScript to JavaScript, with its imports pointed at the published files; what has none is added to `unmapped` */
function convert(file, outDir, unmapped) {
  const source = fs.readFileSync(path.join(srcDir, file), "utf-8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  unmapped.push(...exportsOf.restore(path.join(srcDir, file), js));
  const relative = target => { const r = path.relative(path.join(app, outDir), target).split(path.sep).join("/"); return r.startsWith(".") ? r : "./" + r; };
  return js.replace(/(from\s+|import\s*\(\s*|import\s+)(["'])([^"']+)\2/g, (whole, lead, quote, specifier) => {
    if (specifier === "vitest") return `${lead}${quote}../shim.mjs${quote}`;
    if (absent[specifier]) return `${lead}${quote}../${path.basename(specifier)}.mjs${quote}`;
    if (!specifier.startsWith(".")) return whole;
    const wanted = path.resolve(path.dirname(path.join(srcDir, file)), specifier);
    const published = path.join(dist, path.relative(srcDir, wanted)).replace(/\.(ts|js)$/, ".js");
    if (fs.existsSync(published)) return `${lead}${quote}${relative(published)}${quote}`;
    const own = path.relative(srcDir, wanted).split(path.sep).join("/").replace(/\.(ts|js)$/, ".ts");
    // only files of the test suite: a copy of a source module would have state of its own
    if (/(^|\/)(tests|testing)\/|test-utils/.test(own) && fs.existsSync(path.join(srcDir, own))) return `${lead}${quote}${relative(helper(own, unmapped))}${quote}`;
    unmapped.push(specifier);
    return whole;
  });
}

const helpers = new Map();
function helper(file, unmapped) {
  if (!helpers.has(file)) {
    const target = path.join(app, "h", file.replace(/\.ts$/, "").replace(/\//g, "__") + ".mjs");
    helpers.set(file, { target, missing: [] });
    fs.writeFileSync(target, convert(file, "h", helpers.get(file).missing));
  }
  const { target, missing } = helpers.get(file);
  unmapped.push(...missing);
  return target;
}

const setupErrors = [];
const setup = (suite.setup || []).map(file => `import "./h/${path.basename(helper(file, setupErrors))}";\n`).join("");
if (setupErrors.length > 0) throw new Error("setup: no published file for " + setupErrors.join(", "));
fs.writeFileSync(path.join(app, "setup.mjs"), setup);

const index = [];
files.forEach((file, n) => {
  const unmapped = [];
  const body = convert(file, "t", unmapped);
  if (unmapped.length > 0) { index.push({ n, file, status: "unmapped", why: unmapped.join(", ") }); return; }
  // The file's name goes in front of its tests; imports run first, so this is the first statement of the body
  const setFile = `import { setFile as __setFile } from "../shim.mjs";\n__setFile(${JSON.stringify(file)});\n`;
  fs.writeFileSync(path.join(app, "t", `${n}.mjs`), setFile + body);
  fs.writeFileSync(path.join(app, `one-${n}.mjs`), `import "./setup.mjs";\nimport "./t/${n}.mjs";\nimport { run } from "./shim.mjs";\nrun();\n`);
  index.push({ n, file, status: "converted" });
});
fs.writeFileSync(path.join(app, "index.json"), JSON.stringify(index, null, 1));
console.log(`converted ${index.filter(i => i.status === "converted").length} of ${index.length}; unmapped: ${index.filter(i => i.status === "unmapped").length}`);
if (exportsOf.restored.length > 0) console.log(`restored ${exportsOf.restored.length} export(s) that the published files leave out`);
fs.writeFileSync(path.join(app, "restored.txt"), exportsOf.restored.join("\n") + "\n");
