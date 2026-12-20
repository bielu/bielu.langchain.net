// What the build scripts use of TypeScript 7, which parses in a process of its own.
import { createRequire } from "node:module";
import path from "node:path";

/** @param typescriptDir the folder of the `typescript` package that the compiler uses */
export function loadTypeScript(typescriptDir) {
  const require = createRequire(path.join(typescriptDir, "package.json"));
  const { API } = require("typescript/sync");
  const ast = require("typescript/ast");
  const api = new API();
  process.on("exit", () => api.close());
  return {
    ...ast,
    /** Parses a text and passes the tree to `read`; the tree is gone afterwards */
    parsed(file, text, read) {
      const retained = api.createSourceFile(file, text);
      try { return read(retained.sourceFile); } finally { retained.dispose(); }
    },
    /** TypeScript to JavaScript modules, one file at a time */
    toJavaScript(file, text, target = ast.ScriptTarget.Latest) {
      return api.transpileModule(text, { fileName: path.basename(file), compilerOptions: { target, module: 99 /* ESNext */ } }).outputText;
    },
  };
}
