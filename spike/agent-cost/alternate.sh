# sh spike/agent-cost/alternate.sh [rounds]: .NET and both ways of Node (see node.mjs) by turns, each time a new process, and the mean of each.
# Needs the same as run.sh. 20 rounds take about 37 minutes, and nothing else should run meanwhile. WARM and RUN in seconds. Findings: docs/agent-cost.md
set -e
ROOT=$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd))
cd "$ROOT"
dotnet build spike/agent-cost -c Release -v q -nologo
MSYS_NO_PATHCONV=1 docker run --rm --cpuset-cpus 0-7 --memory 6g -e ROUNDS=${1:-20} -e WARM=${WARM:-25} -e RUN=${RUN:-10} -v "$ROOT/spike/agent-cost:/cost:ro" -v "$ROOT/src/Bielu.LangChain/typescript:/facade:ro" ${IMAGE:-bielu-langchain-build} sh -c '
  mkdir /tmp/node && cd /tmp/node && ln -s /tmp/sdk/node_modules node_modules && cp /tmp/sdk/package.json .
  net() { (cd /cost/bin/Release/net11.0 && dotnet AgentCost.dll); }
  node_() { node --no-warnings /cost/node.mjs /facade; }
  direct() { DIRECT=1 node --no-warnings /cost/node.mjs /facade; }
  i=0
  while [ $i -lt $ROUNDS ]; do
    case $((i % 3)) in 0) net; node_; direct ;; 1) node_; direct; net ;; 2) direct; net; node_ ;; esac
    i=$((i + 1))
  done | tee /tmp/all.txt
  for way in ".NET:" "Node:" "Node, messages"; do
    grep -F "$way" /tmp/all.txt | sed "s/.*answer, \([0-9]*\) answers.*/\1/" | awk -v way="$way" "{ s += \$1; q += \$1 * \$1 } END { m = s / NR; d = NR > 1 ? sqrt((q - NR * m * m) / (NR - 1)) : 0; printf \"%-15s mean %.0f answers/s (+- %.0f, 95%%), %d rounds\n\", way, m, 1.96 * d / sqrt(NR), NR }"
  done'
