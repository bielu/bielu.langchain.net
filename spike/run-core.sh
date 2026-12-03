# Compiles the whole @langchain/core source with --lower-async and reports where it stops.
export NODE_OPTIONS=--max-old-space-size=1400
cd /work/tsclr
git clone -q https://github.com/langchain-ai/langchainjs /tmp/lc && git -C /tmp/lc checkout -q d3ab8fc
cat > core-probe.ts <<'T'
import * as fs from "fs"; import * as path from "path";
import { compile } from "./src/TsClr/compiler";
const root = "/tmp/lc/libs/langchain-core/src";
let files = (fs.readdirSync(root, { recursive: true }) as string[])
  .filter(f => f.endsWith(".ts") && !/(^|\/)(tests|testing)\/|\.test|\.d\.ts/.test(f)).map(f => path.join(root, f)).sort();
const total = files.length;
const failures = new Map<string, string[]>(); const lowering: string[] = [];
files = files.filter(f => {
  try {
    const r = compile({ inputFiles: [f], assemblyName: "x", outputDir: "/tmp/x", packageName: "core", lowerAsync: true });
    lowering.push(...r.diagnostics.filter(d => d.includes("async lowering failed")));
    return true;
  } catch (e: any) {
    const k = String(e.message).split("\n")[0].slice(0, 140);
    failures.set(k, [...(failures.get(k) ?? []), path.relative(root, f)]); return false;
  }
});
console.log("lowering failures", lowering.length); lowering.slice(0, 8).forEach(d => console.log("  " + d.slice(0, 220)));
console.log("files kept", files.length, "of", total);
for (const [k, v] of failures) console.log("  " + v.length + "x " + k + "  e.g. " + v.slice(0, 3).join(", "));
const r = compile({ inputFiles: files, assemblyName: "core", outputDir: "/tmp/w", packageName: "core", lowerAsync: true });
fs.mkdirSync("/tmp/w", { recursive: true }); fs.writeFileSync("/tmp/w/core.il", r.il); console.log("IL chars", r.il.length);
T
timeout 600 npx ts-node core-probe.ts
[ -f /tmp/w/core.il ] || exit 0
cd /tmp/w; echo '{"msbuild-sdks":{"Microsoft.NET.Sdk.IL":"10.0.0-rc.1.25451.107"}}' > global.json
B=/work/tsclr/src/TsClr.Extensions.PackageShims/bin/Debug/net10.0
R=""; for n in TsClr.Runtime TsClr.Node TsClr.Extensions.PackageShims; do R="$R<Reference Include=\"$n\"><HintPath>$B/$n.dll</HintPath></Reference>"; done
echo "<Project Sdk=\"Microsoft.NET.Sdk.IL\"><PropertyGroup><OutputType>Library</OutputType><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup>$R</ItemGroup></Project>" > core.ilproj
timeout 500 dotnet build core.ilproj -v q > b.txt 2>&1; echo "assemble exit $?"; grep -E 'error' b.txt | sed 's/\[.*//' | sort -u > e.txt; wc -l < e.txt; head -15 e.txt
# keep the IL around for inspection
[ -d /out ] && cp core.il e.txt /out/ || true
