# $1 = base | fix; any further arguments filter the test files. Runs the whole vitest suite and prints totals plus failing test names.
# Progress goes to stderr, one line per test file as it finishes, so a long run shows that it is working.
cd /work/tsclr
# Workers: WORKERS, or a quarter of the cores (at least 2); memory, not cores, is what limits.
WORKERS=${WORKERS:-$(n=$(( $(nproc) / 4 )); [ "$n" -lt 2 ] && n=2; echo "$n")}
if [ "$1" = fix ]; then cp -r /local/src/TsClr/. src/TsClr/; cp -r /local/test/. test/; . /local-runtime.sh >&2; fi
shift
npx vitest run --reporter=default --reporter=json --outputFile.json=/tmp/r.json --maxWorkers=$WORKERS "$@" >&2 2>&1 || true
node -e 'const r=require("/tmp/r.json");console.log("TOTAL",r.numTotalTests,"PASS",r.numPassedTests,"FAIL",r.numFailedTests);for(const f of r.testResults)for(const t of f.assertionResults)if(t.status==="failed")console.log("F|"+f.name.replace("/work/tsclr/","")+"|"+t.fullName)'
