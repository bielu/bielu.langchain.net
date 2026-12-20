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
mkdir -p /tmp/sdk /tmp/ilasm /tmp/app
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
step "npm ci"
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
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
node --max-old-space-size=6000 --stack-size=4000 $PROFILE_FLAGS -r ts-node/register/transpile-only compile.ts /tmp/sdk /tmp/graph.json /tmp/app
cd /tmp/app
step "assemble the IL (ilasm)"
echo "   $(wc -l < LangChain.Core.Compiled.il) lines of IL"
dotnet build LangChain.Core.Compiled.ilproj -c Release -v q > build.txt 2>&1 || { echo "ASSEMBLY FAILED"; grep error build.txt | sed 's/\[.*//' | sort -u | head -20; exit 1; }
cp tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll bin/Release/net10.0/
cp bin/Release/net10.0/*.dll tsclr.imports.json /out/
# Native code for the platforms in PLATFORMS ("" for none). The ordinary DLL stays: it runs everywhere, but starts slower.
for rid in ${PLATFORMS-win-x64 linux-x64}; do
  step "precompile for $rid"
  cp -r /build/product/precompile /tmp/precompile-$rid
  dotnet publish /tmp/precompile-$rid/precompile.csproj -c Release -r $rid -p:Assemblies=/tmp/app/bin/Release/net10.0 -o /tmp/published-$rid -v q > /tmp/precompile-$rid.txt 2>&1 || { echo "PRECOMPILE FAILED"; grep error /tmp/precompile-$rid.txt | sort -u | head -20; exit 1; }
  mkdir -p /out/runtimes/$rid
  cp /tmp/published-$rid/LangChain.Core.Compiled.dll /out/runtimes/$rid/
done
step "done"
echo "[$(( $(date +%s) - START ))s] total"
