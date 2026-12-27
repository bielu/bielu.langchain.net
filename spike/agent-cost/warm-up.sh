# sh spike/agent-cost/warm-up.sh [rounds]: answers in each of the first 10 seconds of a new process, by turns: .NET as it is by default,
# with the tiering delay of 1 ms that AgentCost.csproj sets, and Node. CPUS=1 for one processor, SECONDS_EACH for longer runs.
# Needs the image and artifacts/langchain, both from build/build-langchain.sh, and the .NET 11 SDK. Findings: docs/agent-cost.md
set -e
ROOT=$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd))
cd "$ROOT"
dotnet build spike/agent-cost -c Release -v q -nologo
MSYS_NO_PATHCONV=1 docker run --rm --cpuset-cpus 0-7 --cpus ${CPUS:-8} --memory 6g -e CURVE=${SECONDS_EACH:-10} -v "$ROOT/spike/agent-cost:/cost:ro" -v "$ROOT/src/Bielu.LangChain/typescript:/facade:ro" ${IMAGE:-bielu-langchain-build} sh -c '
  # Copied first: from a mounted folder of Windows the DLLs load slowly. The first run is thrown away
  cp -r /cost/bin/Release/net11.0 /tmp/app
  mkdir /tmp/node && cd /tmp/node && ln -s /tmp/sdk/node_modules node_modules && cp /tmp/sdk/package.json .
  net() { (cd /tmp/app && dotnet AgentCost.dll); }
  CURVE=2 net > /dev/null
  for i in $(seq '${1:-3}'); do
    echo "default: $(DOTNET_TC_CallCountingDelayMs=64 net)" # 100, in hexadecimal
    echo "1 ms:    $(net)"
    echo "Node:    $(cd /tmp/node && node --no-warnings /cost/node.mjs /facade)"
  done'
