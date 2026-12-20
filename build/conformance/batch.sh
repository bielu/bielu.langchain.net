# Every test file of a package (PACKAGE, see packages.mjs; default core), in Node and compiled. Output: the conformance summary.
T_LAST=$(date +%s)
lap() { NOW=$(date +%s); echo "   [$((NOW - T_LAST))s] $1"; T_LAST=$NOW; }
set -e
mkdir -p /tmp/app
LOCK=$(node --input-type=module -e 'import { packages } from "/conformance/packages.mjs"; console.log(packages[process.env.PACKAGE || "core"]?.lock ?? "report")')
sh /build/report/install-sdk.sh /build/$LOCK
lap "npm ci"
# The servers of the MCP tests use express, whose depd reads the call sites of V8. Its browser build does not.
[ -f /tmp/sdk/node_modules/depd/index.js ] && cp /tmp/sdk/node_modules/depd/lib/browser/index.js /tmp/sdk/node_modules/depd/index.js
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
# Every file is compiled into one assembly. Its tests run in PARTS processes, each with a share of the files (so a crash or a
# test that changes a global reaches fewer others), JOBS of them at a time. Many tests depend on timing: more jobs make those fail.
PARTS=${PARTS:-4}
JOBS=${JOBS:-2}
# The packages give a test 30 s, see testTimeout in their vitest.config
export NODE_BINARY=$(command -v node)
export TEST_MS=${TEST_MS:-30000}
# A test that blocks the thread ends no run by its own timeout: a run that prints nothing for this long is stopped
IDLE_SEC=${IDLE_SEC:-$((TEST_MS / 1000 + 15))}
: > /tmp/node.txt; : > /tmp/net.txt; : > /tmp/failures.txt
OUT=/tmp/s; APP=$OUT/app
rm -rf $OUT; mkdir -p $APP
ln -s /tmp/sdk/node_modules $APP/node_modules # for the Node programs that tests start
# FILES=<regex>: run only the files whose path matches (to look at one file, or at a few that may interact)
[ -n "$FILES" ] && node /conformance/filter.mjs $A/index.json

{ echo 'import "./setup.mjs";'; for n in $(cat /tmp/included.txt); do echo "import \"./t/$n.mjs\";"; done; echo 'import { run } from "./shim.mjs"; run();'; } > $A/main.mjs
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript $OUT/graph.md $OUT/graph.json $A/main.mjs
node --max-old-space-size=${MEM_MB:-5500} --stack-size=4000 -r ./src/TsClr/register.cjs load.ts /tmp/sdk $OUT/graph.json $APP > $OUT/compile.txt 2>&1 || { echo "COMPILE FAILED: $(grep -m1 -E 'Error' $OUT/compile.txt)"; exit 1; }
lap "compile to IL"
(cd $APP && dotnet build Sdk.ilproj -c Release -v q > build.txt 2>&1) || { echo "ASSEMBLY FAILED: $(grep -m1 error $APP/build.txt | cut -c1-200)"; exit 1; }
cp $APP/tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net11.0/*.dll $APP/bin/Release/net11.0/
lap "assemble the IL"

# Runs "$@" with its output in a file until it ends, prints its total (a timer left by a test may keep it alive) or goes quiet
watched() {
  out=$1; shift
  "$@" > $out 2>&1 & pid=$!; idle=0; size=-1
  while kill -0 $pid 2>/dev/null; do
    sleep 1
    grep -q '^TOTAL' $out && { kill -9 $pid 2>/dev/null; break; }
    now=$(wc -c < $out); if [ "$now" = "$size" ]; then idle=$((idle + 1)); else idle=0; size=$now; fi
    [ $idle -ge $IDLE_SEC ] && kill -9 $pid 2>/dev/null
  done
  wait $pid 2>/dev/null
}

run_part() {
  id=part-$1; d=$OUT/$id; mkdir -p $d
  export CONFORMANCE_PART=$1/$PARTS
  T=$(date +%s)
  lap_p() { NOW=$(date +%s); echo "   [$((NOW - T))s] $id: $1"; T=$NOW; }
  (cd /tmp/sdk && watched $d/node.txt node $A/main.mjs) 2>/dev/null || true
  lap_p "Node"
  # A test that crashes or hangs the runtime ends the process. The last START names it: it is recorded as a failure,
  # skipped, and the part runs again, so that one crash does not hide the tests after it.
  skip='[]'; : > $d/crashed.txt
  for attempt in $(seq 1 40); do
    (cd $APP && export CONFORMANCE_SKIP="$skip" && watched $d/net.txt dotnet bin/Release/net11.0/Sdk.dll) 2>/dev/null || true
    grep -q "^TOTAL" $d/net.txt && break
    last=$(grep '^START ' $d/net.txt | tail -1 | sed 's/^START //')
    if [ -z "$last" ] || grep -qxF "$last" $d/crashed.txt; then echo "NO TOTAL: $id after $attempt runs: $(grep -v '^\(PASS\|FAIL\|GAP\|START\) ' $d/net.txt | head -${NOTOTAL_LINES:-3} | cut -c1-${NOTOTAL_WIDTH:-200} | tr '\n' ' ')" >> /tmp/failures.txt; break; fi
    echo "$last" >> $d/crashed.txt
    skip=$(node -e 'const s=JSON.parse(process.argv[1]);s.push(process.argv[2]);console.log(JSON.stringify(s))' "$skip" "$last")
  done
  while IFS= read -r name; do echo "FAIL $name :: crashed or hung the runtime"; done < $d/crashed.txt >> $d/net.txt
  lap_p "compiled, with $attempt run(s); $(wc -l < $d/crashed.txt) tests crashed or hung the runtime"
}

for part in $(seq 0 $((PARTS - 1))); do
  # ONLY=2 runs just that part
  [ -n "$ONLY" ] && [ "$part" != "$ONLY" ] && continue
  # wait for a free slot
  while [ "$(jobs -r | wc -l)" -ge "$JOBS" ]; do sleep 1; done
  run_part $part &
done
wait
lap "all tests"
# in order, so the output does not depend on which finished first
for part in $(seq 0 $((PARTS - 1))); do
  d=$OUT/part-$part
  [ -f $d/node.txt ] && cat $d/node.txt >> /tmp/node.txt
  [ -f $d/net.txt ] && cat $d/net.txt >> /tmp/net.txt
done
echo "--- Node:  $(grep -c '^PASS' /tmp/node.txt) pass, $(grep -c '^FAIL' /tmp/node.txt) fail, $(grep -c '^GAP' /tmp/node.txt) gap"
echo "--- .NET:  $(grep -c '^PASS' /tmp/net.txt) pass, $(grep -c '^FAIL' /tmp/net.txt) fail, $(grep -c '^GAP' /tmp/net.txt) gap"
node /conformance/compare.mjs /tmp/node.txt /tmp/net.txt $A/index.json /tmp/excluded.json
echo "--- parts that did not finish:"; cat /tmp/failures.txt
echo "--- excluded:"; cat /tmp/excluded.txt | head -60
