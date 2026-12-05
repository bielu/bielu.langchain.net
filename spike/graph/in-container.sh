set -e
mkdir -p /tmp/sdk /tmp/ilasm /tmp/one
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund >/dev/null)
node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /tmp/graph.md /tmp/graph.json

cd /tmp/ilasm
echo '<Project Sdk="Microsoft.NET.Sdk.IL"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>' > p.ilproj
echo '{ "msbuild-sdks": { "Microsoft.NET.Sdk.IL": "10.0.0-rc.1.25451.107" } }' > global.json
echo '.assembly p {}' > p.il
dotnet build p.ilproj -c Release -v q > build.txt 2>&1 || { cat build.txt; exit 1; }
ILASM=$(find "$HOME/.nuget/packages" -type f -name ilasm | head -1)
chmod +x "$ILASM"

cd /work/tsclr
cp /one/one.ts .
node --max-old-space-size=6000 --stack-size=4000 -r ts-node/register/transpile-only one.ts
start=$(date +%s)
"$ILASM" -dll -quiet -output=/tmp/one/All.dll /tmp/one/All.il || { echo "ASSEMBLY FAILED"; exit 1; }
echo "ilasm $(( $(date +%s) - start ))s"
ls -l /tmp/one
