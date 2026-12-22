# Runs inside the build image. $1 = the facade (TypeScript). Output: /out
# The SDK is the JavaScript published to npm, linked into one assembly with the facade last.
# Each step prints how long it took. PROFILE=1 also writes a CPU profile of the compiler to /out/profile.
set -e
START=$(date +%s)
STEP_START=$START
step() {
  NOW=$(date +%s)
  [ -n "$STEP_NAME" ] && echo "[$((NOW - STEP_START))s] $STEP_NAME"
  STEP_NAME=$1
  STEP_START=$NOW
  echo "-> $1"
}
mkdir -p /tmp/app
step "npm ci, unless the image has the packages"
sh /build/report/install-sdk.sh
# Faster files in place of some of the packages' own: build/product/replace/README.md
cp -r /build/product/replace/@langchain /tmp/sdk/node_modules/
APP=/tmp/sdk/node_modules/_app/main.mjs
mkdir -p "$(dirname "$APP")"
echo '{ "name": "_app", "version": "0.0.0", "type": "module" }' > "$(dirname "$APP")/package.json"
step "transpile the facade"
node /build/product/transpile.mjs /work/tsclr/node_modules/typescript "$1" "$APP"
step "link the dependency graph"
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json "$APP"
cd /work/tsclr
cp /build/product/compile.ts .
step "compile to IL (TsClr)"
PROFILE_FLAGS=
[ -n "$PROFILE" ] && PROFILE_FLAGS="--cpu-prof --cpu-prof-dir=/out/profile"
node --max-old-space-size=6000 --stack-size=4000 $PROFILE_FLAGS -r ./src/TsClr/register.cjs compile.ts /tmp/sdk /tmp/graph.json /tmp/app
cd /tmp/app
step "assemble the IL (ilasm)"
echo "   $(wc -l < LangChain.Core.Compiled.il) lines of IL"
# ilasm and crossgen2 are called directly: through MSBuild it is the same result, 1.5 s later
PACKAGES=$HOME/.nuget/packages
ILASM=$(ls -d "$PACKAGES"/runtime.*.microsoft.netcore.ilasm/*/runtimes/*/native/ilasm)
CROSSGEN=$(ls -d "$PACKAGES"/microsoft.netcore.app.crossgen2.*/*/tools/crossgen2)
mkdir -p dll
"$ILASM" -quiet -nologo -optimize -dll -output=dll/LangChain.Core.Compiled.dll LangChain.Core.Compiled.il > ilasm.txt 2>&1 || { echo "ASSEMBLY FAILED"; grep -i error ilasm.txt | sort -u | head -20; exit 1; }
cp /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net11.0/*.dll dll/
cp dll/*.dll tsclr.imports.json /out/
# Native code for the platforms in PLATFORMS ("" for none). The ordinary DLLs stay: they run everywhere, but start slower.
precompile() { # <platform> <assembly>
  case $1 in win-*) OS=windows ;; linux-*) OS=linux ;; *) echo "PRECOMPILE: $1 is not supported"; return 1 ;; esac
  "$CROSSGEN" --targetos:$OS --targetarch:${1##*-} -O -r "$(framework $1)/*.dll" -r "dll/*.dll" "dll/$2.dll" -o "/out/runtimes/$1/$2.dll" > crossgen-$1-$2.txt 2>&1 \
    || { echo "PRECOMPILE FAILED for $1"; grep -i error crossgen-$1-$2.txt | sort -u | head -20; return 1; }
}
framework() { ls -d "$PACKAGES"/microsoft.netcore.app.runtime.$1/*/runtimes/$1/lib/net11.0 2>/dev/null; }
PLATFORMS=${PLATFORMS-win-x64 linux-x64}
if [ -n "$PLATFORMS" ]; then
  step "precompile for $PLATFORMS"
  PIDS=
  for rid in $PLATFORMS; do
    [ -n "$(framework $rid)" ] || dotnet restore /work/tools/tools.ilproj -p:Rid=$rid -v q
    mkdir -p /out/runtimes/$rid
    for dll in LangChain.Core.Compiled TsClr.Runtime; do precompile $rid $dll & PIDS="$PIDS $!"; done
  done
  for pid in $PIDS; do wait $pid; done
fi
step "done"
echo "[$(( $(date +%s) - START ))s] total"
