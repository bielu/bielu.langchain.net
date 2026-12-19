# Every test file of a package (PACKAGE, see packages.mjs; default core), in Node and compiled. Output: the conformance summary.
T_LAST=$(date +%s)
lap() { NOW=$(date +%s); echo "   [$((NOW - T_LAST))s] $1"; T_LAST=$NOW; }
set -e
mkdir -p /tmp/sdk /tmp/app
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
lap "npm ci"
node /conformance/convert.mjs /work/tsclr/node_modules/typescript ${PACKAGE:-core} /tmp/sdk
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
# The IL of the SDK alone is near the largest string Node can hold, so the files run as several assemblies.
# SHARDS: how many assemblies. JOBS: how many of them are built and run at the same time (default 1).
# Each job's compile may use up to MEM_MB/JOBS of heap, so raise the container's memory (DOCKER_MEMORY) with JOBS.
JOBS=${JOBS:-1}
HEAP=$(( ${MEM_MB:-7000} / JOBS ))
: > /tmp/node.txt; : > /tmp/net.txt; : > /tmp/failures.txt
rm -rf /tmp/shard-* /tmp/s
mkdir -p /tmp/s
# FILES=<regex>: run only the files whose path matches (to look at one file, or at a few that may interact)
[ -n "$FILES" ] && node /conformance/filter.mjs $A/index.json
split -n l/${SHARDS:-4} -d /tmp/included.txt /tmp/shard-

run_shard() {
  shard=$1; id=$(basename $shard); d=/tmp/s/$id; mkdir -p $d/app
  T=$(date +%s)
  lap_s() { NOW=$(date +%s); echo "   [$((NOW - T))s] $id: $1"; T=$NOW; }
  echo "== $id: $(wc -l < $shard) files"
  { echo 'import "./setup.mjs";'; for n in $(cat $shard); do echo "import \"./t/$n.mjs\";"; done; echo 'import { run } from "./shim.mjs"; run();'; } > $A/main-$id.mjs
  node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript $d/graph.md $d/graph.json $A/main-$id.mjs
  lap_s "link the graph"
  (cd /tmp/sdk && timeout 600 node $A/main-$id.mjs) > $d/node.txt 2>&1 || true
  lap_s "Node, the shard"
  (cd /work/tsclr && node --max-old-space-size=$HEAP --stack-size=4000 -r ts-node/register/transpile-only load.ts /tmp/sdk $d/graph.json $d/app) > $d/compile.txt 2>&1 || { echo "COMPILE FAILED: $id: $(grep -m1 -E 'Error' $d/compile.txt)" >> /tmp/failures.txt; return; }
  lap_s "compile to IL"
  (cd $d/app && dotnet build Sdk.ilproj -c Release -v q > build.txt 2>&1) || { echo "ASSEMBLY FAILED: $id: $(grep -m1 error $d/app/build.txt | cut -c1-200)" >> /tmp/failures.txt; return; }
  lap_s "assemble the IL"
  cp $d/app/tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll $d/app/bin/Release/net10.0/
  # A test that crashes or hangs the runtime ends the process. The last START names it: it is recorded as a failure,
  # skipped, and the shard runs again, so that one crash does not hide the tests after it.
  skip='[]'; : > $d/crashed.txt
  for attempt in $(seq 1 40); do
    (cd $d/app && CONFORMANCE_SKIP="$skip" dotnet bin/Release/net10.0/Sdk.dll > $d/net.txt 2>&1 & pid=$!; idle=0; size=-1
     # a test that blocks the thread ends no run by its own timeout: stop a run that prints nothing for IDLE_SEC seconds
     while kill -0 $pid 2>/dev/null; do sleep 2; now=$(wc -c < $d/net.txt); if [ "$now" = "$size" ]; then idle=$((idle + 2)); else idle=0; size=$now; fi; [ $idle -ge ${IDLE_SEC:-20} ] && kill -9 $pid 2>/dev/null; done; wait $pid 2>/dev/null) || true
    grep -q "^TOTAL" $d/net.txt && break
    last=$(grep '^START ' $d/net.txt | tail -1 | sed 's/^START //')
    if [ -z "$last" ] || grep -qxF "$last" $d/crashed.txt; then echo "NO TOTAL: $id after $attempt runs: $(grep -v '^\(PASS\|FAIL\|GAP\|START\) ' $d/net.txt | head -${NOTOTAL_LINES:-3} | cut -c1-${NOTOTAL_WIDTH:-200} | tr '\n' ' ')" >> /tmp/failures.txt; break; fi
    echo "$last" >> $d/crashed.txt
    skip=$(node -e 'const s=JSON.parse(process.argv[1]);s.push(process.argv[2]);console.log(JSON.stringify(s))' "$skip" "$last")
  done
  while IFS= read -r name; do echo "FAIL $name :: crashed or hung the runtime"; done < $d/crashed.txt >> $d/net.txt
  echo "   $id: $(wc -l < $d/crashed.txt) tests crashed or hung the runtime"
  lap_s "run compiled, with $attempt run(s)"
}

for shard in /tmp/shard-*; do
  # ONLY=02 runs just that shard
  [ -n "$ONLY" ] && [ "$(basename $shard)" != "shard-$ONLY" ] && continue
  # wait for a free slot
  while [ "$(jobs -r | wc -l)" -ge "$JOBS" ]; do sleep 1; done
  run_shard $shard &
done
wait
lap "all shards"
# in shard order, so the output does not depend on which finished first
for shard in /tmp/shard-*; do
  d=/tmp/s/$(basename $shard)
  [ -f $d/node.txt ] && cat $d/node.txt >> /tmp/node.txt
  [ -f $d/net.txt ] && cat $d/net.txt >> /tmp/net.txt
done
echo "--- Node:  $(grep -c '^PASS' /tmp/node.txt) pass, $(grep -c '^FAIL' /tmp/node.txt) fail, $(grep -c '^GAP' /tmp/node.txt) gap"
echo "--- .NET:  $(grep -c '^PASS' /tmp/net.txt) pass, $(grep -c '^FAIL' /tmp/net.txt) fail, $(grep -c '^GAP' /tmp/net.txt) gap"
node /conformance/compare.mjs /tmp/node.txt /tmp/net.txt $A/index.json /tmp/excluded.json
echo "--- shards that did not finish:"; cat /tmp/failures.txt
echo "--- excluded:"; cat /tmp/excluded.txt | head -60
