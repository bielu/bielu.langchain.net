# Runs inside the container: builds the example and executes it.
set -e
cd /work/tsclr
git clone -q https://github.com/langchain-ai/langchainjs /tmp/lc && git -C /tmp/lc checkout -q d3ab8fc
SRC=/tmp/lc/libs/langchain-core/src
cp /example/app.ts $SRC/app.ts
cp /example/build.ts ./build-example.ts
NODE_OPTIONS=--max-old-space-size=2048 npx ts-node build-example.ts $SRC /tmp/out
cd /tmp/out
dotnet build HumanMessage.ilproj -v q > build.txt 2>&1 || { echo "ASSEMBLY FAILED"; grep error build.txt | sed 's/\[.*//' | sort -u | head -20; exit 1; }
echo "--- run"
cp tsclr.imports.json bin/Debug/net10.0/
[ -d /out ] && cp HumanMessage.il /out/ || true
timeout 60 dotnet bin/Debug/net10.0/HumanMessage.dll
