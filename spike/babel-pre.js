// usage: node babel-pre.js in.ts out.ts
const babel = require("/work/babel/node_modules/@babel/core");
const fs = require("fs");
const p = n => require.resolve("/work/babel/node_modules/@babel/" + n);
const out = babel.transformFileSync(process.argv[2], {
  babelrc: false, configFile: false,
  presets: [[p("preset-typescript"), { allowDeclareFields: true }]],
  plugins: [p("plugin-transform-async-generator-functions"), p("plugin-transform-async-to-generator"), p("plugin-transform-regenerator")],
});
fs.writeFileSync(process.argv[3], out.code);
