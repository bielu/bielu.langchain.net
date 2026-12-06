set -e
mkdir -p /tmp/sdk /tmp/app
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
APP=
if [ -f /app.mjs ]; then
  # A package of its own, so that its imports resolve like an application's
  APP=/tmp/sdk/node_modules/_app/main.mjs
  mkdir -p "$(dirname "$APP")"
  cp /app.mjs "$APP"
  echo '{ "name": "_app", "version": "0.0.0", "type": "module" }' > "$(dirname "$APP")/package.json"
fi
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json $APP
cd /work/tsclr
if [ -d /local/src ]; then
  # Try the working copy of the compiler and runtime, ahead of moving the pin
  cp -r /local/src/TsClr/. src/TsClr/
  for p in TsClr.Runtime TsClr.Node; do (cd /local/src/$p && tar --exclude=bin --exclude=obj -cf - .) | tar -xf - -C src/$p; done
  dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q >/tmp/rt.txt 2>&1 || { grep error /tmp/rt.txt | head; exit 1; }
fi
cp /load/load.ts .
node --max-old-space-size=6000 --stack-size=4000 -r ts-node/register/transpile-only load.ts /tmp/sdk /tmp/graph.json /tmp/app
cd /tmp/app
dotnet build Sdk.ilproj -c Release -v q > build.txt 2>&1 || { grep error build.txt | head; exit 1; }
cp tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll bin/Release/net10.0/
if [ -n "$APP" ]; then
  (cd /tmp/sdk && timeout 120 node "$APP") > /tmp/node.txt 2>&1 || true
  timeout 120 dotnet bin/Release/net10.0/Sdk.dll > /tmp/net.txt 2>&1 && code=0 || code=$?
  echo "--- Node"; cat /tmp/node.txt
  echo "--- .NET (exit $code)"; head -60 /tmp/net.txt
  if diff -q /tmp/node.txt /tmp/net.txt >/dev/null; then echo "--- SAME"; else echo "--- DIFFERENT"; fi
else
  timeout 120 dotnet bin/Release/net10.0/Sdk.dll 2>&1 | head -40
  echo "exit ${PIPESTATUS[0]}"
fi
