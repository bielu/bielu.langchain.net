# Runs inside the build image. Output: build-report.md, dependency-graph.md and progress.svg in /out
set -e
mkdir -p /tmp/sdk /tmp/ilasm
cp /build/report/package.json /build/report/package-lock.json /tmp/sdk/
(cd /tmp/sdk && npm ci --ignore-scripts --no-audit --no-fund)

node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript /out/dependency-graph.md /tmp/graph.json

# Building any IL project restores ilasm, which is then called directly
cd /tmp/ilasm
echo '<Project Sdk="Microsoft.NET.Sdk.IL"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>' > p.ilproj
echo '{ "msbuild-sdks": { "Microsoft.NET.Sdk.IL": "10.0.0-rc.1.25451.107" } }' > global.json
echo '.assembly p {}' > p.il
dotnet build p.ilproj -c Release -v q > build.txt 2>&1 || { cat build.txt; exit 1; }
ILASM=$(find "$HOME/.nuget/packages" -type f -name ilasm | head -1)
[ -n "$ILASM" ] || { echo "ilasm not found"; exit 1; }
chmod +x "$ILASM"

cd /work/tsclr
cp /build/report/report.ts /build/report/link.ts ./
node --max-old-space-size=6000 --stack-size=4000 -r ts-node/register/transpile-only link.ts /tmp/sdk "$ILASM" /tmp/graph.json /out/dependency-graph.md
PLAN_FILE=/plan/PLAN.md TSCLR_COMMIT=$(git rev-parse HEAD) node -r ts-node/register/transpile-only report.ts /tmp/sdk "$ILASM" /out/build-report.md
