#!/bin/bash
# Phase 0b: module linking, real dependencies, @langchain/core itself.
cd /work/tsclr
tail_run() { timeout 400 npx ts-node src/TsClr/cli.ts run "$1" > /tmp/o.txt 2>&1; echo "[exit $?]" >> /tmp/o.txt; grep -E "Collected|Compiling npm|rror|Warning: Failed|failed|^\[exit|^RESULT" /tmp/o.txt | cut -c1-220 | head -14; }
app() { # dir, packages..., code on stdin
  d=/tmp/app-$1; shift; mkdir -p $d/src; cat > $d/src/index.ts
  (cd $d && echo '{"name":"app","main":"src/index.ts"}' > package.json && npm install --ignore-scripts --silent "$@")
  rm -rf /work/tsclr/.out /tmp/.npm-build /work/tsclr/.npm-build; tail_run $d/package.json
}
echo "=== relative import in own project"
mkdir -p /tmp/rel/src && echo '{"name":"rel","main":"src/index.ts"}' > /tmp/rel/package.json
echo 'export const x = "linked";' > /tmp/rel/src/other.ts
echo 'import { x } from "./other"; console.log("RESULT", x);' > /tmp/rel/src/index.ts
tail_run /tmp/rel/package.json

echo "=== same file names inside a dependency"
mkdir -p /tmp/col/src /tmp/col/node_modules/dep/a /tmp/col/node_modules/dep/b
echo '{"name":"col","main":"src/index.ts","dependencies":{"dep":"1.0.0"}}' > /tmp/col/package.json
echo '{"name":"dep","version":"1.0.0","type":"module","main":"main.js"}' > /tmp/col/node_modules/dep/package.json
echo 'export const name = "from-a";' > /tmp/col/node_modules/dep/a/index.js
echo 'export const name = "from-b";' > /tmp/col/node_modules/dep/b/index.js
printf 'import { name as a } from "./a/index.js";\nimport { name as b } from "./b/index.js";\nexport const both = a + " " + b;\n' > /tmp/col/node_modules/dep/main.js
echo 'import { both } from "dep"; console.log("RESULT", both);' > /tmp/col/src/index.ts
rm -rf .out .npm-build; tail_run /tmp/col/package.json

echo "=== mustache"; app mustache mustache <<'T'
import Mustache from "mustache"; console.log("RESULT", Mustache.render("hi {{n}}", { n: "there" }));
T
echo "=== p-queue@6"; app pqueue p-queue@6 <<'T'
import PQueue from "p-queue"; const q = new PQueue({ concurrency: 1 }); q.add(async () => 1).then(v => console.log("RESULT", v));
T
echo "=== @cfworker/json-schema"; app cf @cfworker/json-schema <<'T'
import { Validator } from "@cfworker/json-schema"; console.log("RESULT", new Validator({ type: "number" }).validate(1).valid);
T
echo "=== zod"; app zod zod <<'T'
import { z } from "zod"; console.log("RESULT", z.object({ a: z.string() }).parse({ a: "ok" }).a);
T
echo "=== @langchain/core/messages"; app core @langchain/core <<'T'
import { HumanMessage } from "@langchain/core/messages"; console.log("RESULT", new HumanMessage("hello").content);
T

echo "=== whole @langchain/core source through compile()"
git clone -q https://github.com/langchain-ai/langchainjs /tmp/lc && git -C /tmp/lc checkout -q d3ab8fc
cat > /tmp/whole.ts <<'T'
import * as fs from "fs"; import * as path from "path";
import { compile } from "/work/tsclr/src/TsClr/compiler";
const root = "/tmp/lc/libs/langchain-core/src";
const files = (fs.readdirSync(root, { recursive: true }) as string[])
  .filter(f => f.endsWith(".ts") && !/(^|\/)(tests|testing)\/|\.test|\.d\.ts/.test(f)).map(f => path.join(root, f));
let ok = 0; const fail = new Map<string, number>();
for (const f of files) {
  try { compile({ inputFiles: [f], assemblyName: "x", outputDir: "/tmp/x", packageName: "core" }); ok++; }
  catch (e: any) { const k = String(e.message).split("\n")[0].slice(0, 120); fail.set(k, (fail.get(k) ?? 0) + 1); }
}
console.log("per-file IL generation: ok", ok, "of", files.length); console.log([...fail].sort((a, b) => b[1] - a[1]).slice(0, 8));
try { const r = compile({ inputFiles: files, assemblyName: "core", outputDir: "/tmp/w", packageName: "core" });
  fs.mkdirSync("/tmp/w", { recursive: true }); fs.writeFileSync("/tmp/w/core.il", r.il); console.log("whole: IL bytes", r.il.length); }
catch (e: any) { console.log("whole failed:", String(e.message).slice(0, 300)); }
T
cp /tmp/whole.ts ./whole.ts; sed -i 's#/work/tsclr/src#./src#' whole.ts; timeout 400 npx ts-node whole.ts
if [ -f /tmp/w/core.il ]; then
  cd /tmp/w
  echo '{"msbuild-sdks":{"Microsoft.NET.Sdk.IL":"10.0.0-rc.1.25451.107"}}' > global.json
  R=/work/tsclr/src/TsClr.Runtime/bin/Debug/net10.0/TsClr.Runtime.dll
  echo "<Project Sdk=\"Microsoft.NET.Sdk.IL\"><PropertyGroup><OutputType>Library</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><Reference Include=\"TsClr.Runtime\"><HintPath>$R</HintPath></Reference></ItemGroup></Project>" > core.ilproj
  timeout 400 dotnet build core.ilproj -v q > b.txt 2>&1; echo "assemble exit $?"; grep -c ' error' b.txt; grep ' error' b.txt | sed 's/\[.*//' | sort -u | head -12
fi
echo "=== TsClr own tests"; cd /work/tsclr; timeout 500 npx vitest run 2>&1 | tail -15
