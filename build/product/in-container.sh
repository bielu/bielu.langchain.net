# Runs inside the build image. $1 = the facade (TypeScript). Output: /out
# The SDK is the JavaScript published to npm, linked into one assembly with the facade last.
set -e
mkdir -p /tmp/sdk /tmp/ilasm /tmp/app
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
APP=/tmp/sdk/node_modules/_app/main.mjs
mkdir -p "$(dirname "$APP")"
echo '{ "name": "_app", "version": "0.0.0", "type": "module" }' > "$(dirname "$APP")/package.json"
node /build/product/transpile.mjs /work/tsclr/node_modules/typescript "$1" "$APP"
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json "$APP"
cd /work/tsclr
cp /build/product/compile.ts .
node --max-old-space-size=6000 --stack-size=4000 -r ts-node/register/transpile-only compile.ts /tmp/sdk /tmp/graph.json /tmp/app
cd /tmp/app
dotnet build LangChain.Core.Compiled.ilproj -c Release -v q > build.txt 2>&1 || { echo "ASSEMBLY FAILED"; grep error build.txt | sed 's/\[.*//' | sort -u | head -20; exit 1; }
cp tsclr.imports.json /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net10.0/*.dll bin/Release/net10.0/
cp bin/Release/net10.0/*.dll tsclr.imports.json /out/
