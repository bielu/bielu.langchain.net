# $1 = a test file of @langchain/core, relative to its src directory. Output: Node's and .NET's lines and their difference.
set -e
mkdir -p /tmp/sdk /tmp/app
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
node /conformance/convert.mjs /work/tsclr/node_modules/typescript /work/langchainjs/libs/langchain-core/src "$1" /tmp/sdk || { echo "NOT RUN: an import has no published file"; exit 2; }
APP=/tmp/sdk/node_modules/_app/main.mjs
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json $APP
cd /work/tsclr
if [ -d /local/src ]; then
  cp -r /local/src/TsClr/. src/TsClr/
  for p in TsClr.Runtime TsClr.Node; do (cd /local/src/$p && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/$p; done
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q >/tmp/rt.txt 2>&1 || { grep error /tmp/rt.txt | head; exit 1; }
fi
cp /load/load.ts .
node --max-old-space-size=6000 --stack-size=4000 -r ts-node/register/transpile-only load.ts /tmp/sdk /tmp/graph.json /tmp/app
cd /tmp/app
dotnet build Sdk.ilproj -c Release -v q > build.txt 2>&1 || { grep error build.txt | head; exit 1; }
cp tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll bin/Release/net10.0/
(cd /tmp/sdk && timeout 300 node "$APP") > /tmp/node.txt 2>&1 || true
timeout 600 dotnet bin/Release/net10.0/Sdk.dll > /tmp/net.txt 2>&1 || true
echo "--- Node:  $(grep '^TOTAL' /tmp/node.txt)"
echo "--- .NET:  $(grep '^TOTAL' /tmp/net.txt)"
grep -q "^TOTAL" /tmp/net.txt || { echo "--- .NET produced no total; its output:"; head -15 /tmp/net.txt; }
diff <(grep -E "^(PASS|FAIL|GAP) " /tmp/node.txt) <(grep -E "^(PASS|FAIL|GAP) " /tmp/net.txt) | head -40 || true
