const babel = require("@babel/core");
const cases = {
  asyncMethod: "class A { async f() { return 1 } }",
  asyncGenMethod: "class A { async *f() { yield 1 } }",
  forOfAwait: "async function f(xs) { for (const x of xs) { await x } }",
  forOfNoAwait: "async function f(xs) { await 0; for (const x of xs) { x() } }",
  asyncArrow: "const f = async () => { await 1 }",
  superInAsync: "class B extends A { async f() { return super.f() } }",
  forAwait: "async function f(xs) { for await (const x of xs) { x() } }",
  tryCatch: "async function f() { try { await 1 } catch { return 2 } }",
  optionalCatchParam: "async function f() { try { await 1 } catch (e) { return e } }",
  privateField: "class A { #x = 1; async f() { return this.#x } }",
  destruct: "async function f() { const { a, ...r } = await g(); return r }",
};
const base = ["async-generator-functions", "async-to-generator", "regenerator"];
for (const [name, code] of Object.entries(cases)) {
  const run = ps => { try { babel.transformSync(code, { filename: "x.ts", babelrc: false, configFile: false, plugins: ps.map(p => require.resolve("@babel/plugin-transform-" + p)) }); return "ok"; } catch (e) { return "FAIL " + e.message.split("\n")[0].replace(/^.*?x\.ts: /, "").slice(0, 90); } };
  console.log(name.padEnd(20), "all:", run(base), "| without regenerator:", run(base.slice(0, 2)));
}
console.log(require("@babel/core/package.json").version, require("@babel/plugin-transform-regenerator/package.json").version);
