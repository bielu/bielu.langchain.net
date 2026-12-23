// Collects every module reachable from the public entry points of the SDK, using
// Node's own resolver, and writes it as a report and as JSON.
// Runs in the build image:
//   node --experimental-import-meta-resolve graph.mjs <npm project dir> <typescript dir> <report.md> <graph.json>
import fs from "node:fs";
import path from "node:path";
import { createRequire, isBuiltin } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadTypeScript } from "../typescript.mjs";

const [project, typescriptDir, reportFile, jsonFile, program] = process.argv.slice(2);
const ts = loadTypeScript(typescriptDir);
const modules = path.join(project, "node_modules");
const relative = file => path.relative(modules, file).split(path.sep).join("/");

/** The packages whose every export is a root of the graph */
const ROOTS = ["langchain", "@langchain/core", "@langchain/langgraph", "@langchain/langgraph-checkpoint", "@langchain/langgraph-sdk",
  // GRAPH_ROOTS: more of them, as the conformance run of a provider has
  ...(process.env.GRAPH_ROOTS ?? "").split(",").filter(Boolean)];

/** Exports that are not roots, because what they need is not installed */
const LEFT_OUT = [
  { pattern: /^@langchain\/langgraph-sdk\/react/, reason: "React bindings for browser UIs; they need `react`, an optional peer that is not installed" },
];
const leftOut = [];

/** What a file asks for: `import` and `export from`, `require()`, and `import()` */
function requests(file) {
  const found = [];
  const isText = node => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
  const add = (kind, node) => found.push({ kind, specifier: node && isText(node) ? node.text : null });
  const visit = node => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      add("import", node.moduleSpecifier);
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      add("dynamic", node.arguments[0]);
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      add("require", node.arguments[0]);
    }
    node.forEachChild(visit);
  };
  ts.parsed(file, fs.readFileSync(file, "utf-8"), visit);
  return found;
}

/**
 * The MCP SDK checks JSON schemas with ajv in Node, which generates code at run time. For hosts that do not allow that it has a
 * validator that interprets the schema; compiled code needs that one.
 */
const MCP_SHIMS = /^(@modelcontextprotocol\/\w+)\/_shims$/;
function mcpShims(name) {
  const file = path.join(modules, "_prelude", `${name.replace(/\W+/g, "-").slice(1)}-shims.mjs`);
  fs.writeFileSync(file, `export { CfWorkerJsonSchemaValidator as DefaultJsonSchemaValidator } from "${name}/validators/cf-worker";\nexport const CORS_IS_POSSIBLE = false;\nexport { default as process } from "node:process";\n`);
  return file;
}

/** The file or built-in that Node would load, or the reason it would not */
function resolve(kind, specifier, parent) {
  const shims = MCP_SHIMS.exec(specifier);
  if (shims) return { file: mcpShims(shims[1]) };
  if (isBuiltin(specifier)) return { builtin: specifier.replace(/^node:/, "") };
  try {
    const target = kind === "require"
      ? createRequire(parent).resolve(specifier)
      : fileURLToPath(import.meta.resolve(specifier, pathToFileURL(parent).href));
    // import.meta.resolve answers for a relative path whether or not the file is there
    return fs.existsSync(target) ? { file: target } : { error: "ENOENT" };
  } catch (err) {
    return { error: err.code ?? err.message };
  }
}

const packageName = specifier => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

/** The package.json that governs a file */
function owner(file) {
  for (let dir = path.dirname(file); ; dir = path.dirname(dir)) {
    const manifest = path.join(dir, "package.json");
    if (fs.existsSync(manifest)) {
      const json = JSON.parse(fs.readFileSync(manifest, "utf-8"));
      if (json.name) return { dir, json };
    }
  }
}

const order = [];
const edges = [];
const seen = new Set();

/** Depth first, so that `order` lists dependencies before the files that need them */
function visit(file) {
  if (seen.has(file)) return; // also breaks import cycles
  seen.add(file);
  if (/\.(js|mjs|cjs)$/.test(file)) {
    for (const { kind, specifier } of requests(file)) {
      const edge = { from: file, kind, specifier, ...(specifier === null ? {} : resolve(kind, specifier, file)) };
      edges.push(edge);
      if (edge.file) visit(edge.file);
    }
  }
  order.push(file);
}

// The prelude is visited first, so that it runs first. It gets a package of its own,
// inside the project, for its imports to resolve.
const prelude = path.join(modules, "_prelude", "index.mjs");
fs.mkdirSync(path.dirname(prelude), { recursive: true });
fs.copyFileSync(fileURLToPath(new URL("prelude.mjs", import.meta.url)), prelude);
fs.copyFileSync(fileURLToPath(new URL("streams/readable-stream.mjs", import.meta.url)), path.join(path.dirname(prelude), "readable-stream.mjs"));
fs.writeFileSync(path.join(path.dirname(prelude), "package.json"), '{ "name": "_prelude", "version": "0.0.0", "type": "module" }');
visit(prelude);

// Every subpath of each root package, as an application could import it
const entry = path.join(project, "entry.mjs");
const unexpanded = [];
for (const name of ROOTS) {
  const { exports } = JSON.parse(fs.readFileSync(path.join(modules, name, "package.json"), "utf-8"));
  for (const key of Object.keys(exports)) {
    if (key.includes("*")) { unexpanded.push(`${name} ${key}`); continue; }
    if (key.endsWith("package.json")) continue;
    const specifier = name + key.slice(1);
    const left = LEFT_OUT.find(l => l.pattern.test(specifier));
    if (left) { leftOut.push([specifier, left.reason]); continue; }
    const target = resolve("import", specifier, entry);
    if (!target.file) throw new Error(`cannot resolve the export ${specifier}: ${target.error}`);
    visit(target.file);
  }
}

// A program to compile with the SDK comes last, after everything it can import
if (program) visit(path.resolve(program));

// Files that only an import() asks for: they are in the graph, but a program could run without them
const staticTargets = new Set(edges.filter(e => e.kind !== "dynamic" && e.file).map(e => e.file));
const dynamicOnly = [...new Set(edges.filter(e => e.kind === "dynamic" && e.file && !staticTargets.has(e.file)).map(e => e.file))];

/** Optional peers that are not installed are expected; anything else is a gap */
function isOptionalPeer(edge) {
  const { json } = owner(edge.from);
  const name = packageName(edge.specifier);
  return Boolean(json.peerDependenciesMeta?.[name]?.optional);
}

const failed = edges.filter(e => e.error);
const optional = failed.filter(isOptionalPeer);
const unresolved = failed.filter(e => !isOptionalPeer(e));
const nonLiteral = edges.filter(e => e.specifier === null);
const builtins = new Map();
for (const e of edges.filter(e => e.builtin)) {
  if (!builtins.has(e.builtin)) builtins.set(e.builtin, new Set());
  builtins.get(e.builtin).add(relative(e.from));
}

const packages = new Map();
for (const file of order) {
  const { dir, json } = owner(file);
  const key = relative(dir).replace(/\/node_modules\//g, " > ");
  if (!packages.has(key)) packages.set(key, { version: json.version, es: 0, cjs: 0, other: 0 });
  const isModule = file.endsWith(".mjs") || (file.endsWith(".js") && owner(file).json.type === "module");
  packages.get(key)[isModule ? "es" : /\.(js|cjs)$/.test(file) ? "cjs" : "other"]++;
}

const code = text => "`" + String(text).replace(/`/g, "'") + "`";
const table = (header, rows) => [header, header.map(() => "---"), ...rows].map(r => `| ${r.join(" | ")} |`).join("\n");
const followed = kind => edges.filter(e => e.kind === kind && e.file).length;
const list = (items, none) => items.length ? [...new Set(items)].sort().map(i => `- ${i}`) : [none];
const describe = e => `${code(e.specifier)} from ${code(relative(e.from))} (${e.kind}, ${e.error})`;

const report = [
  "# Dependency graph",
  "",
  "Generated by `sh build/report/run.sh`; do not edit by hand.",
  "",
  `Every module reachable from the exports of ${ROOTS.map(code).join(" and ")}, resolved by Node ${process.version} itself.`,
  "A [prelude](../build/report/prelude.mjs) runs first and brings in `web-streams-polyfill`.",
  "These files are also compiled as one assembly, [linked below](#linked-as-one-assembly).",
  "The [build report](build-report.md) counts every published file instead, so its totals differ.",
  "",
  `## ${order.length} files in ${packages.size} packages`,
  "",
  table(["Package", "Version", "ES modules", "CommonJS", "Other"],
    [...packages].sort(([a], [b]) => a.localeCompare(b)).map(([name, p]) => [name, p.version, p.es, p.cjs, p.other])),
  "",
  "## Imports",
  "",
  table(["Kind", "Count"], [
    ["`import` and `export from`, followed", followed("import")],
    ["`require()`, followed", followed("require")],
    ["`import()`, followed", followed("dynamic")],
    ["Node built-ins", edges.filter(e => e.builtin).length],
    ["Optional peer dependencies, not installed", optional.length],
    ["Computed specifiers, which cannot be followed", nonLiteral.length],
    ["**Unresolved**", unresolved.length],
  ]),
  "",
  "## Unresolved",
  "",
  ...list(unresolved.map(describe), "None."),
  "",
  "## Computed specifiers",
  "",
  ...list(nonLiteral.map(e => `${code(relative(e.from))} (${e.kind})`), "None."),
  "",
  "## Optional peers that are not installed",
  "",
  ...list(optional.map(e => code(packageName(e.specifier))), "None."),
  "",
  "## Node built-ins reached",
  "",
  table(["Built-in", "Files", "Example"],
    [...builtins].sort(([a], [b]) => a.localeCompare(b)).map(([name, files]) => [code(name), files.size, code([...files][0])])),
  "",
  "## Only reached through `import()`",
  "",
  ...list(dynamicOnly.map(f => code(relative(f))), "None."),
  "",
  "## Exports left out",
  "",
  ...(leftOut.length > 0 ? [table(["Export", "Why"], leftOut.map(([name, why]) => [code(name), why]))] : ["None."]),
  "",
  "## Export patterns not expanded",
  "",
  ...list(unexpanded.map(code), "None."),
  "",
].join("\n");
fs.writeFileSync(reportFile, report);

fs.writeFileSync(jsonFile, JSON.stringify({
  order: order.map(relative),
  edges: edges.filter(e => e.file).map(e => ({ from: relative(e.from), kind: e.kind, specifier: e.specifier, to: relative(e.file) })),
}, null, 1));

console.log(`graph: ${order.length} files, ${packages.size} packages, ${unresolved.length} unresolved`);
