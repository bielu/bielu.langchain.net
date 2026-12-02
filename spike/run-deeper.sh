#!/bin/bash
cd /work/tsclr
echo "=== identical specifier from two folders"
mkdir -p /tmp/col/src /tmp/col/node_modules/dep/a /tmp/col/node_modules/dep/b; D=/tmp/col/node_modules/dep
echo '{"name":"col","main":"src/index.ts","dependencies":{"dep":"1.0.0"}}' > /tmp/col/package.json
echo '{"name":"dep","version":"1.0.0","type":"module","main":"main.js"}' > $D/package.json
for x in a b; do echo "export const v = 'from-$x';" > $D/$x/base.js; printf 'import { v } from "./base.js";\nexport const %s = v;\n' $x > $D/$x/index.js; done
printf 'import { a } from "./a/index.js";\nimport { b } from "./b/index.js";\nexport const both = a + " " + b;\n' > $D/main.js
echo 'import { both } from "dep"; console.log("RESULT", both);' > /tmp/col/src/index.ts
timeout 200 npx ts-node src/TsClr/cli.ts run /tmp/col/package.json 2>&1 | grep -E "RESULT|rror" | head -4

echo "=== zod assembly errors"
mkdir -p /tmp/z/src; cd /tmp/z; echo '{"name":"z","main":"src/index.ts"}' > package.json; npm install --ignore-scripts --silent zod@4.6.7
echo 'import { z } from "zod"; console.log(typeof z);' > src/index.ts; cd /work/tsclr; rm -rf .out .npm-build
timeout 300 npx ts-node src/TsClr/cli.ts build /tmp/z/package.json > /tmp/z.txt 2>&1
P=$(ls .npm-build/*zod*/*.ilproj); (cd $(dirname $P) && dotnet build $(basename $P) -v q 2>&1 | grep -E "error" | sed 's/\[.*//' | sort -u | head -6)

echo "=== langchain-core minus files that fail IL generation"
git clone -q https://github.com/langchain-ai/langchainjs /tmp/lc && git -C /tmp/lc checkout -q d3ab8fc
cat > whole.ts <<'T'
import * as fs from "fs"; import * as path from "path";
import { compile } from "./src/TsClr/compiler";
const root = "/tmp/lc/libs/langchain-core/src";
let files = (fs.readdirSync(root, { recursive: true }) as string[])
  .filter(f => f.endsWith(".ts") && !/(^|\/)(tests|testing)\/|\.test|\.d\.ts/.test(f)).map(f => path.join(root, f));
const total = files.length;
files = files.filter(f => { try { compile({ inputFiles: [f], assemblyName: "x", outputDir: "/tmp/x", packageName: "core" }); return true; } catch { return false; } });
console.log("files kept", files.length, "of", total);
try { const r = compile({ inputFiles: files, assemblyName: "core", outputDir: "/tmp/w", packageName: "core" });
  fs.mkdirSync("/tmp/w", { recursive: true }); fs.writeFileSync("/tmp/w/core.il", r.il); console.log("IL chars", r.il.length); }
catch (e: any) { console.log("failed:", String(e.message).slice(0, 300)); }
T
timeout 300 npx ts-node whole.ts
if [ -f /tmp/w/core.il ]; then
  cd /tmp/w; echo '{"msbuild-sdks":{"Microsoft.NET.Sdk.IL":"10.0.0-rc.1.25451.107"}}' > global.json
  echo "<Project Sdk=\"Microsoft.NET.Sdk.IL\"><PropertyGroup><OutputType>Library</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><Reference Include=\"TsClr.Runtime\"><HintPath>/work/tsclr/src/TsClr.Runtime/bin/Debug/net10.0/TsClr.Runtime.dll</HintPath></Reference></ItemGroup></Project>" > core.ilproj
  timeout 300 dotnet build core.ilproj -v q > b.txt 2>&1; echo "assemble exit $?"; grep -E 'error' b.txt | sed 's/\[.*//' | sort -u | head -8
fi
echo "=== test262 sample"; cd /work/tsclr; ls test262/test262-checkout | head -3; timeout 150 npm run test262:quick 2>&1 | tail -8
