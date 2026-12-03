// Runs lowerAsync's Babel configuration over @langchain/core with extra plugins, and groups failures.
const fs = require("fs"), path = require("path");
const babel = require("@babel/core");
const root = "/tmp/lc/libs/langchain-core/src";
const files = fs.readdirSync(root, { recursive: true }).filter(f => f.endsWith(".ts") && !/(^|\/)(tests|testing)\/|\.test|\.d\.ts/.test(f));
const base = ["async-generator-functions", "async-to-generator", "regenerator"];
const sets = { four: ["for-of", "destructuring", "object-rest-spread", "optional-catch-binding"] };
for (const [name, extra] of Object.entries(sets)) {
  const errs = new Map(); let n = 0;
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    if (!/\basync\b|function\s*\*|^\s*\*\w/m.test(src)) continue;
    try {
      babel.transformSync(src, { filename: f, babelrc: false, configFile: false, sourceType: "unambiguous",
        presets: [[require.resolve("@babel/preset-typescript"), { allowDeclareFields: true }]],
        plugins: [...extra, ...base].map(p => require.resolve("@babel/plugin-transform-" + p)) });
    } catch (e) { n++; const k = e.message.split("\n")[0].replace(/^.*?\.ts: /, ""); errs.set(k, [...(errs.get(k) || []), f]); }
  }
  console.log("== " + name + ": " + n + " failures");
  for (const [k, v] of errs) console.log("  " + v.length + "x " + k.slice(0, 150) + "  e.g. " + v.slice(0, 3).join(", "));
}
