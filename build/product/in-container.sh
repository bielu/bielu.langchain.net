# Runs inside the build image. $1 = the facade (TypeScript). Output: /out
# PROVIDERS ("OpenAI Anthropic" by default, "" for none): a DLL for each, LangChain.<name>.Compiled.dll, linked against the core.
# Its entry is /providers/<name>/<name in lower case>.ts, from src/Bielu.LangChain.<name>/typescript.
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
node /build/product/patch.mjs /tmp/sdk/node_modules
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
PROVIDERS=${PROVIDERS-OpenAI Anthropic}
ASSEMBLIES=LangChain.Core.Compiled
if [ -n "$PROVIDERS" ]; then
  step "compile the providers: $PROVIDERS"
  # Each reads the core modules again for what they export, but does not emit them: the core graph is the one above
  cp /build/providers/compile.ts compile-provider.ts
  PIDS=
  for name in $PROVIDERS; do
    entry=$(echo "$name" | tr "A-Z" "a-z")
    ASSEMBLIES="$ASSEMBLIES LangChain.$name.Compiled"
    node /build/product/transpile.mjs /work/tsclr/node_modules/typescript "/providers/$name/$entry.ts" "$(dirname "$APP")/$entry.mjs"
    { node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph-$entry.md /tmp/graph-$entry.json "$(dirname "$APP")/$entry.mjs" \
      && node --max-old-space-size=3000 --stack-size=4000 -r ./src/TsClr/register.cjs compile-provider.ts /tmp/sdk /tmp/graph.json /tmp/graph-$entry.json LangChain.$name.Compiled /tmp/app; } \
      > /tmp/compile-$entry.txt 2>&1 & PIDS="$PIDS $!"
  done
  FAILED=
  for pid in $PIDS; do wait $pid || FAILED=1; done
  for name in $PROVIDERS; do entry=$(echo "$name" | tr "A-Z" "a-z"); echo "   $name: $(tail -1 /tmp/compile-$entry.txt)"; done
  [ -z "$FAILED" ] || { for name in $PROVIDERS; do cat /tmp/compile-$(echo "$name" | tr "A-Z" "a-z").txt | tail -20; done; exit 1; }
fi
cd /tmp/app
step "assemble the IL (ilasm)"
echo "   $(wc -l < LangChain.Core.Compiled.il) lines of IL"
# ilasm and crossgen2 are called directly: through MSBuild it is the same result, 1.5 s later
PACKAGES=$HOME/.nuget/packages
ILASM=$(ls -d "$PACKAGES"/runtime.*.microsoft.netcore.ilasm/*/runtimes/*/native/ilasm)
CROSSGEN=$(ls -d "$PACKAGES"/microsoft.netcore.app.crossgen2.*/*/tools/crossgen2)
mkdir -p dll
assemble() { "$ILASM" -quiet -nologo -optimize -dll -output=dll/$1.dll $1.il > ilasm-$1.txt 2>&1 || { echo "ASSEMBLY FAILED: $1"; grep -i error ilasm-$1.txt | sort -u | head -20; return 1; }; }
PIDS=
for dll in $ASSEMBLIES; do assemble $dll & PIDS="$PIDS $!"; done
for pid in $PIDS; do wait $pid || exit 1; done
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
    for dll in $ASSEMBLIES TsClr.Runtime; do precompile $rid $dll & PIDS="$PIDS $!"; done
  done
  for pid in $PIDS; do wait $pid || exit 1; done
fi
step "done"
echo "[$(( $(date +%s) - START ))s] total"
