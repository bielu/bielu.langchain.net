#!/bin/sh
# Runs a probe directory (main.mjs and the files beside it) in Node and in the compiled assembly.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker run --rm --memory 8g -v "$ROOT/build:/build:ro" -v "$ROOT/spike/load:/load:ro" -v "$ROOT/build/conformance:/conformance:ro" -v "$ROOT/$1:/probe:ro" ${SHOW_IL:+-e SHOW_IL="$SHOW_IL"} ${IL_LINES:+-e IL_LINES=$IL_LINES} ${TSCLR:+-v "$TSCLR:/local:ro"} \
  bielu-langchain-build bash -c '
set -e
mkdir -p /tmp/sdk /tmp/app; cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
A=/tmp/sdk/node_modules/_app; mkdir -p $A; cp /probe/* $A/; cp /conformance/shim.mjs $A/; echo "{\"name\":\"_app\",\"version\":\"0.0.0\",\"type\":\"module\"}" > $A/package.json
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json $A/main.mjs >/dev/null
cd /work/tsclr; cp /load/load.ts .
if [ -d /local/src ]; then
  cp -r /local/src/TsClr/. src/TsClr/
  for p in TsClr.Runtime TsClr.Node; do (cd /local/src/$p && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/$p; done
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q >/tmp/rt.txt 2>&1 || { grep error /tmp/rt.txt | head; exit 1; }
fi
node --max-old-space-size=6000 --stack-size=4000 -r ts-node/register/transpile-only load.ts /tmp/sdk /tmp/graph.json /tmp/app >/dev/null
if [ -n "$SHOW_IL" ]; then ls /tmp/app/*.il | head -3; grep -h -A${IL_LINES:-40} "$SHOW_IL" /tmp/app/Sdk.il | head -${IL_LINES:-40}; exit 0; fi
cd /tmp/app; dotnet build Sdk.ilproj -c Release -v q > build.txt 2>&1 || { grep error build.txt | head; exit 1; }
cp tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll bin/Release/net10.0/
echo "--- Node"; (cd /tmp/sdk && node $A/main.mjs) 2>&1 | head -20
echo "--- .NET"; timeout 120 dotnet bin/Release/net10.0/Sdk.dll 2>&1 | head -20'
