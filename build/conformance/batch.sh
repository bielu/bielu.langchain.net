# Every test file of @langchain/core, in Node and compiled. Output: the conformance summary.
T_LAST=$(date +%s)
lap() { NOW=$(date +%s); echo "   [$((NOW - T_LAST))s] $1"; T_LAST=$NOW; }
set -e
mkdir -p /tmp/sdk /tmp/app
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
lap "npm ci"
node /conformance/convert.mjs /work/tsclr/node_modules/typescript /work/langchainjs/libs/langchain-core/src /tmp/sdk
A=/tmp/sdk/node_modules/_app
cd $A
# A file that does not run alone in Node under the stand-in has no baseline to compare with
echo "[]" > /tmp/excluded.json
: > /tmp/included.txt; : > /tmp/excluded.txt
NUMBERS=$(node -e 'for (const i of JSON.parse(require("fs").readFileSync("index.json"))) if (i.status==="converted") console.log(i.n)')
# The files do not depend on each other and the machine has cores to spare; memory is what limits
echo "$NUMBERS" | xargs -P 8 -I{} sh -c 'cd /tmp/sdk && timeout 60 node '$A'/one-{}.mjs > /tmp/one-{}.txt 2>&1 || true'
for f in $NUMBERS; do
  if grep -q '^TOTAL' /tmp/one-$f.txt; then echo $f >> /tmp/included.txt; else echo "$f $(grep -m1 -E 'Error|error' /tmp/one-$f.txt | cut -c1-150)" >> /tmp/excluded.txt; fi
done
node -e '
const fs=require("fs");const ex=fs.readFileSync("/tmp/excluded.txt","utf8").split("\n").filter(Boolean);
fs.writeFileSync("/tmp/excluded.json",JSON.stringify(ex));'
echo "included: $(wc -l < /tmp/included.txt), excluded: $(wc -l < /tmp/excluded.txt)"
lap "Node baseline, file by file"
cd /work/tsclr
if [ -d /local/src ]; then
  cp -r /local/src/TsClr/. src/TsClr/
  for p in TsClr.Runtime TsClr.Node; do (cd /local/src/$p && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/$p; done
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q >/tmp/rt.txt 2>&1 || { grep error /tmp/rt.txt | head; exit 1; }
fi
cp /load/load.ts .
# The IL of the SDK alone is near the largest string Node can hold, so the files run as several assemblies
: > /tmp/node.txt; : > /tmp/net.txt; : > /tmp/failures.txt
rm -f /tmp/shard-*
split -n l/${SHARDS:-4} -d /tmp/included.txt /tmp/shard-
for shard in /tmp/shard-*; do
  # ONLY=02 runs just that shard
  [ -n "$ONLY" ] && [ "$(basename $shard)" != "shard-$ONLY" ] && continue
  echo "== $(basename $shard): $(wc -l < $shard) files"
  { for n in $(cat $shard); do echo "import \"./t/$n.mjs\";"; done; echo 'import { run } from "./shim.mjs"; run();'; } > $A/main.mjs
  rm -rf /tmp/app && mkdir -p /tmp/app
  node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json $A/main.mjs
  lap "link the graph"
  (cd /tmp/sdk && timeout 600 node $A/main.mjs) >> /tmp/node.txt 2>&1 || true
  lap "Node, the shard"
  (cd /work/tsclr && node --max-old-space-size=7000 --stack-size=4000 -r ts-node/register/transpile-only load.ts /tmp/sdk /tmp/graph.json /tmp/app) > /tmp/compile.txt 2>&1 || { echo "COMPILE FAILED: $(basename $shard): $(grep -m1 -E 'Error' /tmp/compile.txt)" | tee -a /tmp/failures.txt; continue; }
  lap "compile to IL"
  (cd /tmp/app && dotnet build Sdk.ilproj -c Release -v q > build.txt 2>&1) || { echo "ASSEMBLY FAILED: $(basename $shard): $(grep -m1 error /tmp/app/build.txt | cut -c1-200)" | tee -a /tmp/failures.txt; continue; }
  lap "assemble the IL"
  cp /tmp/app/tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll /tmp/app/bin/Release/net10.0/
  # A test that crashes or hangs the runtime ends the process. The last START names it: it is recorded as a failure,
  # skipped, and the shard runs again, so that one crash does not hide the tests after it.
  skip='[]'; : > /tmp/crashed.txt
  for attempt in $(seq 1 40); do
    (cd /tmp/app && CONFORMANCE_SKIP="$skip" timeout 900 dotnet bin/Release/net10.0/Sdk.dll) > /tmp/net-shard.txt 2>&1 || true
    grep -q "^TOTAL" /tmp/net-shard.txt && break
    last=$(grep '^START ' /tmp/net-shard.txt | tail -1 | sed 's/^START //')
    if [ -z "$last" ] || grep -qxF "$last" /tmp/crashed.txt; then echo "NO TOTAL: $(basename $shard) after $attempt runs: $(grep -v '^\(PASS\|FAIL\|GAP\|START\) ' /tmp/net-shard.txt | head -3 | cut -c1-200 | tr '\n' ' ')" | tee -a /tmp/failures.txt; break; fi
    echo "$last" >> /tmp/crashed.txt
    skip=$(node -e 'const s=JSON.parse(process.argv[1]);s.push(process.argv[2]);console.log(JSON.stringify(s))' "$skip" "$last")
  done
  while IFS= read -r name; do echo "FAIL $name :: crashed or hung the runtime"; done < /tmp/crashed.txt >> /tmp/net-shard.txt
  echo "   $(basename $shard): $(wc -l < /tmp/crashed.txt) tests crashed or hung the runtime"
  lap "run compiled, with $attempt run(s)"
  cat /tmp/net-shard.txt >> /tmp/net.txt
done
echo "--- Node:  $(grep -c '^PASS' /tmp/node.txt) pass, $(grep -c '^FAIL' /tmp/node.txt) fail, $(grep -c '^GAP' /tmp/node.txt) gap"
echo "--- .NET:  $(grep -c '^PASS' /tmp/net.txt) pass, $(grep -c '^FAIL' /tmp/net.txt) fail, $(grep -c '^GAP' /tmp/net.txt) gap"
node /conformance/compare.mjs /tmp/node.txt /tmp/net.txt $A/index.json /tmp/excluded.json
echo "--- shards that did not finish:"; cat /tmp/failures.txt
echo "--- excluded:"; cat /tmp/excluded.txt | head -60
