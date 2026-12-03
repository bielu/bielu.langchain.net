# For each PR: apply only its new test to unfixed main (must fail), then run it on the PR head (must pass).
cd /work/tsclr
git fetch -q https://github.com/davidwhitney/TsClr main && git branch -f upmain FETCH_HEAD
t() { npx vitest run $1 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E '^ +Tests ' | tr -s ' '; }
build() { dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Debug -v q >/dev/null 2>&1 || echo "BUILD FAILED"; }
for r in 1 2 3 4 5 6 7 fix/switch-nested-break; do
  if [[ $r == fix/* ]]; then git fetch -q https://github.com/bielu/TsClr $r; else git fetch -q https://github.com/davidwhitney/TsClr pull/$r/head; fi
  head=$(git rev-parse FETCH_HEAD); tests=$(git diff --name-only --diff-filter=A upmain...$head -- test)
  git checkout -qf upmain; git clean -qfd src test; git checkout -q $head -- $tests; build
  echo "$r $(echo $tests) | main:$(t "$tests")"
  git reset -q --hard; git checkout -qf $head; git clean -qfd src test; build
  echo "$r | fix:$(t "$tests")"
done
