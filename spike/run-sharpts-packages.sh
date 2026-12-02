#!/bin/bash
S=/work/sharpts-tool/sharpts
go() { rm -rf out; mkdir out; timeout 150 $S --compile "$1" -o out/app.dll > o.txt 2>&1; echo "[compile exit $?]"; head -c 700 o.txt; echo; [ -f out/app.dll ] && timeout 60 dotnet out/app.dll 2>&1 | head -8 | cut -c1-250; }
mkdir -p /tmp/r && cd /tmp/r
echo "=== long await (untyped)"; echo 'async function main() { const v = await new Promise((r: any) => { setTimeout(() => { r("value"); }, 32000); }); console.log("got", v); } main();' > l.ts; go l.ts
echo "=== extends Error"; echo 'class E extends Error {} console.log(new E("m") instanceof E);' > e.ts; go e.ts
echo "=== async does not block caller"; echo 'async function f() { await new Promise((r: any) => { setTimeout(() => { r(1); }, 20); }); console.log("2 resumed"); } f(); console.log("1 caller");' > b.ts; go b.ts
npm init -y >/dev/null; npm pkg set type=module; npm install --ignore-scripts --silent mustache p-queue@6 @cfworker/json-schema zod@4.6.7 @langchain/core@1.5.1
t() { echo "=== $1"; echo "$2" > main.ts; go main.ts; }
t mustache 'import Mustache from "mustache"; console.log("RESULT", Mustache.render("hi {{n}}", { n: "there" }));'
t p-queue 'import PQueue from "p-queue"; const q = new PQueue({ concurrency: 1 }); q.add(async () => 1).then((v: any) => console.log("RESULT", v));'
t json-schema 'import { Validator } from "@cfworker/json-schema"; console.log("RESULT", new Validator({ type: "number" }).validate(1).valid);'
t zod 'import { z } from "zod"; console.log("RESULT", z.object({ a: z.string() }).parse({ a: "ok" }).a);'
t langchain-messages 'import { HumanMessage } from "@langchain/core/messages"; console.log("RESULT", new HumanMessage("hello").content);'
echo "=== langchain-core TypeScript source"
git clone -q https://github.com/langchain-ai/langchainjs /tmp/lc && git -C /tmp/lc checkout -q d3ab8fc
cp -r /tmp/lc/libs/langchain-core/src ./core-src; echo 'import { HumanMessage } from "./core-src/messages/index.js"; console.log("RESULT", new HumanMessage("hello").content);' > main.ts; go main.ts
