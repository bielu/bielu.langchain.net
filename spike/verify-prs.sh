# Re-verifies every open PR exactly as published. Run in image tsclr-spike with /out mounted.
# $1 = space separated PR numbers, $2 = extra fork branches not yet opened as PRs
cd /work/tsclr
UP=https://github.com/davidwhitney/TsClr; FORK=https://github.com/bielu/TsClr
git config user.email spike@localhost; git config user.name spike
git fetch -q $UP main && git branch -f upmain FETCH_HEAD
refs=""
for n in $1; do git fetch -q $UP pull/$n/head && git branch -f pr$n FETCH_HEAD; refs="$refs pr$n"; done
for b in $2; do git fetch -q $FORK $b && git branch -f ${b//\//-} FETCH_HEAD; refs="$refs ${b//\//-}"; done
echo "upstream main $(git rev-parse --short upmain)"
clean() { git checkout -qf "$1" && git clean -qfd src test; }
build() { dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Debug -v q >/tmp/build.txt 2>&1 || { echo "BUILD FAILED"; grep error /tmp/build.txt | head -5; return 1; }; }
suite() {
  rm -f /tmp/r.json; timeout 1500 npx vitest run --reporter=json --outputFile=/tmp/r.json --maxWorkers=2 >/dev/null 2>&1
  [ -f /tmp/r.json ] || { echo "suite: NO RESULT (timeout or crash)"; return; }
  node -e 'const r=require("/tmp/r.json");console.log("suite: total",r.numTotalTests,"pass",r.numPassedTests,"fail",r.numFailedTests,"failed-files",r.testResults.filter(f=>f.status==="failed").length);const o=[];for(const f of r.testResults){if(f.status==="failed"&&!f.assertionResults.length)console.log("  FILE FAILED",f.name);for(const t of f.assertionResults)if(t.status==="failed"){console.log("  F|"+f.name.replace("/work/tsclr/","")+"|"+t.fullName);o.push(f.name)}}require("fs").writeFileSync("/tmp/failed",[...new Set(o)].join("\n"))'
  for f in $(cat /tmp/failed); do echo "  rerun alone ${f#/work/tsclr/}: $(npx vitest run ${f#/work/tsclr/} 2>&1 | grep -E '^ .*Tests ' | sed 's/\x1b\[[0-9;]*m//g')"; done
}
for r in $refs; do
  echo "=================== $r: $(git log -1 --format=%s $r)  [$(git rev-list --count upmain..$r) commit(s)]"
  tests=$(git diff --name-only --diff-filter=A upmain...$r -- test)
  clean upmain; git checkout -q $r -- $tests; build || continue
  echo "new test on unfixed main: $(npx vitest run $tests 2>&1 | grep -E '^ .*Tests ' | sed 's/\x1b\[[0-9;]*m//g')"
  git reset -q --hard; clean $r; build || continue
  suite
done
echo "=================== all merged"
clean upmain; git checkout -qB merged
for r in $refs; do git merge -q --no-edit $r >/dev/null 2>&1 || { echo "CONFLICT merging $r: $(git diff --name-only --diff-filter=U | tr '\n' ' ')"; git merge --abort; }; done
build && suite
echo "=================== unfixed main"; clean upmain; build && suite
echo DONE
