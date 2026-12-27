# sh spike/agent-cost/run.sh: what one answer of the chat agent costs in LangChain itself, the same JavaScript compiled and on Node.
# Needs the image and artifacts/langchain, both from build/build-langchain.sh, and the .NET 11 SDK. Findings: docs/agent-cost.md
set -e
ROOT=$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd))
cd "$ROOT"
dotnet build spike/agent-cost -c Release -v q -nologo
MSYS_NO_PATHCONV=1 docker run --rm --cpuset-cpus 0-7 --memory 6g -v "$ROOT/spike/agent-cost:/cost:ro" -v "$ROOT/src/Bielu.LangChain/typescript:/facade:ro" ${IMAGE:-bielu-langchain-build} sh -c '
  (cd /cost/bin/Release/net11.0 && dotnet AgentCost.dll)
  mkdir /tmp/node && cd /tmp/node && ln -s /tmp/sdk/node_modules node_modules && cp /tmp/sdk/package.json . && node --no-warnings /cost/node.mjs /facade && DIRECT=1 node --no-warnings /cost/node.mjs /facade'
