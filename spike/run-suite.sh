# $1 = base | fix. Runs the whole vitest suite and prints totals plus failing test names.
cd /work/tsclr
if [ "$1" = fix ]; then cp -r /local/src/TsClr/. src/TsClr/; cp -r /local/test/. test/; . /local-runtime.sh >&2; fi
npx vitest run --reporter=json --outputFile=/tmp/r.json --maxWorkers=2 >/dev/null 2>&1
node -e 'const r=require("/tmp/r.json");console.log("TOTAL",r.numTotalTests,"PASS",r.numPassedTests,"FAIL",r.numFailedTests);for(const f of r.testResults)for(const t of f.assertionResults)if(t.status==="failed")console.log("F|"+f.name.replace("/work/tsclr/","")+"|"+t.fullName)'
