// Turns the test files of a package (see packages.mjs) into programs for the build image: TypeScript to JavaScript,
// `vitest` to the stand-in, and relative imports to the published files in `dist`, which mirror `src`.
//   node convert.mjs <typescript dir> <package> <npm project dir> [test file, relative to src]...
// Without test files it takes every *.test.ts (not *.int.test.ts). Writes _app/t/<n>.mjs and _app/index.json.
// Helper files of the tests, which are not published, are converted too, to _app/h.
import fs from "node:fs";
import path from "node:path";
import { loadTypeScript } from "/build/typescript.mjs";
import { packages } from "./packages.mjs";
import { exportRestorer } from "./restore-exports.mjs";

const [typescriptDir, packageName, project, ...named] = process.argv.slice(2);
const ts = loadTypeScript(typescriptDir);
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
// The files of a package are published under the same names: those of the package itself, and of core, whose test helpers others use
const folders = [[srcDir, dist], [path.join(process.env.SOURCES || "/work", packages.core.src), path.join(project, "node_modules", ...packages.core.name.split("/"), "dist")]];
function publishedFile(source, packageDir) {
  const [from, to] = folders.find(([dir]) => source.startsWith(dir + path.sep)) ?? folders[0];
  return path.join(from === srcDir ? packageDir : to, path.relative(from, source)).replace(/\.(ts|js)$/, ".js");
}
// Where the tests look for their fixtures: next to the packages, so that a fixture that runs as a program finds those
const fixtures = path.join(project, "test-sources");
fs.rmSync(fixtures, { recursive: true, force: true });
fs.cpSync(srcDir, fixtures, { recursive: true });
fs.writeFileSync(path.join(fixtures, "package.json"), '{ "type": "module" }');
const files = (named.length > 0 ? named : find(srcDir).map(f => path.relative(srcDir, f).split(path.sep).join("/"))).sort();

fs.mkdirSync(path.join(app, "t"), { recursive: true });
fs.mkdirSync(path.join(app, "h"), { recursive: true });
fs.writeFileSync(path.join(app, "package.json"), '{ "name": "_app", "version": "0.0.0", "type": "module" }');
fs.copyFileSync(new URL("./shim.mjs", import.meta.url), path.join(app, "shim.mjs"));
fs.copyFileSync(new URL("./node-server.mjs", import.meta.url), path.join(app, "node-server.mjs"));

// Packages that only the tests use and that cannot be compiled (native code): constructing one is a gap
const absent = { "@langchain/langgraph-checkpoint-sqlite": ["SqliteSaver"] };
for (const [name, exported] of Object.entries(absent)) {
  fs.writeFileSync(path.join(app, `${path.basename(name)}.mjs`), `import { Gap } from "./shim.mjs";\n` + exported.map(e =>
    `export class ${e} { constructor() { throw new Gap("${name}"); } static fromConnString() { throw new Gap("${name}"); } }\n`).join(""));
}

const exportsOf = exportRestorer(ts, srcDir, dist);

const workspace = new Map(Object.entries(suite.workspace ?? {}).map(([name, file]) => [name, path.join(process.env.SOURCES || "/work", file)]));
const inWorkspace = file => [...workspace.values()].some(entry => file.startsWith(path.dirname(entry) + path.sep));

/**
 * vi.mock("name", () => import("./stand-in.js")): the test, and the package under test as it sees it, get the stand-in. That
 * package is copied for it, since other files in the program test the one that uses the real module.
 */
function moduleMocks(file, source, unmapped) {
  const mocks = new Map();
  const js = source.replace(/vi\.mock\(\s*"([^"]+)",\s*\(\) => import\("(\.[^"]+)"\)\s*\);/g, (_, name, standIn) => {
    const own = path.relative(srcDir, path.resolve(path.dirname(path.join(srcDir, file)), standIn)).split(path.sep).join("/");
    const isNew = !helpers.has(own.replace(/\.js$/, ".ts"));
    const target = helper(own.replace(/\.js$/, ".ts"), unmapped);
    // vitest complains about what a stand-in lacks when it is used; a module already does when it is linked
    if (isNew) fs.appendFileSync(target, `\nexport * from "${name}";\n`);
    mocks.set(name, target);
    return "";
  });
  if (mocks.size === 0) return { js, mocks, packageDir: dist };
  const packageDir = path.join(app, "mocked", [...mocks.keys()].join("+").replace(/[^\w+]/g, "_"));
  if (!fs.existsSync(packageDir)) for (const each of fs.readdirSync(dist, { recursive: true })) {
    if (!each.endsWith(".js")) continue;
    const target = path.join(packageDir, each);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, withMocks(fs.readFileSync(path.join(dist, each), "utf-8"), mocks, path.dirname(target)));
  }
  return { js, mocks, packageDir };
}
const importSpecifier = /(from\s+|import\s*\(\s*|import\s+)(["'])([^"']+)\2/g;
const relativeFrom = (dir, target) => { const r = path.relative(dir, target).split(path.sep).join("/"); return /^\.\.?\//.test(r) ? r : "./" + r; };
const withMocks = (js, mocks, dir) => js.replace(importSpecifier, (whole, lead, quote, specifier) =>
  mocks.has(specifier) ? `${lead}${quote}${relativeFrom(dir, mocks.get(specifier))}${quote}` : whole);

/** TypeScript to JavaScript, with its imports pointed at the published files; what has none is added to `unmapped` */
function convert(file, outDir, unmapped) {
  const source = fs.readFileSync(path.join(srcDir, file), "utf-8");
  const written = ts.toJavaScript(file, source, ts.ScriptTarget.ES2022)
    // the module as it is, for a stand-in of it
    .replace(/const (\w+) = await vi\.importActual\(("[^"]+")\);/g, "import * as $1 from $2;");
  const fromSource = suite.fromSource ?? [];
  unmapped.push(...exportsOf.restore(path.join(srcDir, file), written).filter(missing => !fromSource.some(f => missing.endsWith(f.replace(/\.ts$/, ".js")))));
  const { js, mocks, packageDir } = moduleMocks(file, written, unmapped);
  const relative = target => relativeFrom(path.join(app, outDir), target);
  const folder = /\b__dirname\b/.test(js) ? `const __dirname = ${JSON.stringify(path.join(fixtures, path.dirname(file)))};\n` : "";
  return folder + js.replace(importSpecifier, (whole, lead, quote, specifier) => {
    if (specifier === "vitest") return `${lead}${quote}../shim.mjs${quote}`;
    if (absent[specifier]) return `${lead}${quote}../${path.basename(specifier)}.mjs${quote}`;
    if (mocks.has(specifier)) return `${lead}${quote}${relative(mocks.get(specifier))}${quote}`;
    if (workspace.has(specifier)) return `${lead}${quote}${relative(helper(path.relative(srcDir, workspace.get(specifier)), unmapped))}${quote}`;
    if (!specifier.startsWith(".")) return whole;
    const wanted = path.resolve(path.dirname(path.join(srcDir, file)), specifier);
    const own = path.relative(srcDir, wanted).split(path.sep).join("/").replace(/\.(ts|js)$/, ".ts");
    const useSource = outDir === "t" && fromSource.includes(own);
    const published = publishedFile(wanted, packageDir);
    if (!useSource && fs.existsSync(published)) return `${lead}${quote}${relative(published)}${quote}`;
    // only files of the test suite: a copy of a source module would have state of its own
    if ((/(^|\/)(tests|testing)\/|test-utils/.test(own) || inWorkspace(wanted) || useSource) && fs.existsSync(path.join(srcDir, own))) return `${lead}${quote}${relative(helper(own, unmapped))}${quote}`;
    unmapped.push(specifier);
    return whole;
  });
}

const helpers = new Map();
function helper(file, unmapped) {
  if (!helpers.has(file)) {
    const target = path.join(app, "h", file.replace(/\.ts$/, "").replace(/^(\.\.\/)+/, "").replace(/\//g, "__") + ".mjs");
    helpers.set(file, { target, missing: [] });
    const server = suite.nodeServers?.[file];
    const own = server ? target.replace(/\.mjs$/, ".server.mjs") : target;
    fs.writeFileSync(own, convert(file, "h", helpers.get(file).missing));
    if (server) fs.writeFileSync(target, `import { remoteServer } from "../node-server.mjs";\nexport const ${server} = remoteServer(${JSON.stringify(own)}, "${server}");\n`);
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
