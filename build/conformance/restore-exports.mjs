// The published files leave out exports that nothing in the package uses, and the tests import some of them. This adds such a
// name back to the published file, in the build container only and so for Node and the compiled run alike. No code is added:
// the name is either declared in the file and only lacks its export, or its source file re-exports it from another one.
import fs from "node:fs";
import path from "node:path";

export function exportRestorer(ts, srcDir, dist) {
  const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);

  /** Names a file exports, and the names declared or imported at its top level */
  function namesOf(file) {
    const exported = new Set(), local = new Set();
    for (const s of parse(file, fs.readFileSync(file, "utf-8")).statements) {
      if (ts.isExportDeclaration(s)) {
        if (s.exportClause && ts.isNamedExports(s.exportClause)) for (const e of s.exportClause.elements) exported.add(e.name.text);
        else if (s.exportClause) exported.add(s.exportClause.name.text);
        else if (s.moduleSpecifier.text.startsWith(".")) for (const n of namesOf(path.resolve(path.dirname(file), s.moduleSpecifier.text)).exported) exported.add(n);
        continue;
      }
      const names = [];
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) { if (ts.isIdentifier(d.name)) names.push(d.name.text); }
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name) names.push(s.name.text);
      if (ts.isImportDeclaration(s) && s.importClause) {
        if (s.importClause.name) local.add(s.importClause.name.text);
        const bindings = s.importClause.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) for (const e of bindings.elements) local.add(e.name.text);
      }
      const isExported = (ts.canHaveModifiers(s) ? ts.getModifiers(s) ?? [] : []).some(m => m.kind === ts.SyntaxKind.ExportKeyword);
      for (const n of names) { local.add(n); if (isExported) exported.add(n); }
    }
    return { exported, local };
  }

  const published = source => path.join(dist, path.relative(srcDir, source)).replace(/\.ts$/, ".js");

  /** True when the published file of \`source\` exports \`name\`, restoring it if it can be */
  function ensure(source, name, visited = new Set()) {
    const key = source + "|" + name;
    if (visited.has(key)) return false;
    visited.add(key);
    const target = published(source);
    if (!fs.existsSync(target)) return false;
    const { exported, local } = namesOf(target);
    if (exported.has(name)) return true;
    if (local.has(name)) { append(target, `export { ${name} };`); return true; }
    if (!fs.existsSync(source)) return false;
    for (const s of parse(source, fs.readFileSync(source, "utf-8")).statements) {
      if (!ts.isExportDeclaration(s) || !s.moduleSpecifier || !s.moduleSpecifier.text.startsWith(".")) continue;
      let original = name;
      if (s.exportClause) {
        if (!ts.isNamedExports(s.exportClause)) continue;
        const element = s.exportClause.elements.find(e => e.name.text === name);
        if (!element) continue;
        original = (element.propertyName ?? element.name).text;
      }
      const from = path.resolve(path.dirname(source), s.moduleSpecifier.text).replace(/\.js$/, ".ts");
      if (!ensure(from, original, visited)) continue;
      append(target, `export { ${original === name ? name : `${original} as ${name}`} } from "${s.moduleSpecifier.text.replace(/\.ts$/, ".js")}";`);
      return true;
    }
    return false;
  }
  const restored = [];
  function append(file, line) { fs.appendFileSync(file, `\n${line}\n`); restored.push(`${path.relative(dist, file).split(path.sep).join("/")}: ${line}`); }

  /** Makes the names that \`code\` (a converted file that stood at \`file\`) imports from the package available; returns those that are not */
  function restore(file, code) {
    const missing = [];
    for (const s of parse(file, code).statements) {
      if (!ts.isImportDeclaration(s) || !s.moduleSpecifier.text.startsWith(".")) continue;
      const bindings = s.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const source = path.resolve(path.dirname(file), s.moduleSpecifier.text).replace(/\.js$/, ".ts");
      if (!fs.existsSync(published(source))) continue;
      for (const e of bindings.elements) {
        const name = (e.propertyName ?? e.name).text;
        if (!ensure(source, name)) missing.push(`${name} of ${s.moduleSpecifier.text}`);
      }
    }
    return missing;
  }
  return { restore, restored };
}
