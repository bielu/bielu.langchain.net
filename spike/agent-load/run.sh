# sh spike/agent-load/run.sh: the agent of the API service and the same agent in LangChain.js on Node, under load, against a stand-in model
# with fixed timing. Needs the image and src/Bielu.LangChain.ApiService built in Release. The service gets cores 0-7, model and users 8-15.
# THREADS: how many threads LangChain gets in .NET. KINDS="net" leaves Node out. SERVICE_CPUS and USER_CPUS: other cores.
# LEVELS: how many users at once; SECONDS_EACH: how long each level runs. Findings: docs/agent-load.md
set -e
ROOT=$(cd "$(dirname "$0")/../.." && (pwd -W 2>/dev/null || pwd))
export MSYS_NO_PATHCONV=1
APP=agent-load-service USERS=agent-load-users IMAGE=${IMAGE:-bielu-langchain-build}
trap 'docker rm -f $APP $USERS >/dev/null 2>&1' EXIT
docker run -d --name $APP --cpuset-cpus ${SERVICE_CPUS:-0-7} -e LangChain__Threads=${THREADS:-1} --memory 6g -v "$ROOT/spike/agent-load:/load:ro" \
  -v "$ROOT/src/Bielu.LangChain.ApiService/bin/Release/net11.0:/app:ro" $IMAGE sleep infinity >/dev/null
docker run -d --name $USERS --network container:$APP --cpuset-cpus ${USER_CPUS:-8-15} --memory 3g -v "$ROOT/spike/agent-load:/load:ro" $IMAGE sleep infinity >/dev/null
docker exec $APP sh -c 'mkdir -p /tmp/node && cd /tmp/node && cp -r /tmp/sdk/package.json /tmp/sdk/package-lock.json /tmp/sdk/node_modules . && npm i --no-audit --no-fund --ignore-scripts @langchain/ollama@1.3.2 >/dev/null 2>&1; cp /load/node-service.mjs .'

# Starts the stand-in model and makes sure that it answers with the delay asked for, not an older one that still runs
model() { # first token, between tokens, in ms
  [ -z "$MODEL_PID" ] || docker exec $USERS sh -c "kill $MODEL_PID"
  MODEL_PID=$(docker exec -e FIRST_MS=$1 -e TOKEN_MS=$2 $USERS sh -c 'node /load/model.mjs > /tmp/model.log 2>&1 & echo $!')
  sleep 1
  took=$(docker exec $APP curl -s -o /dev/null -w '%{time_total}' -d '{"model":"m","stream":true,"messages":[{"role":"user","content":"hi"}]}' http://127.0.0.1:11434/api/chat)
  echo "the model itself answers in $took s"
  awk "BEGIN { exit !($took * 1000 >= $1 + 29 * $2) }" || { echo "that is less than it should wait"; exit 1; }
}
load() { # title, levels
  for kind in ${KINDS:-net node}; do
    port=5200; [ $kind = net ] || port=5300
    echo "== $1, $kind"
    docker exec $USERS node /load/client.mjs http://127.0.0.1:$port/chat "add 17 and 25" "$2" "${SECONDS_EACH:-10}"
    docker exec $APP sh -c "awk '/VmRSS/ {printf \"memory %d MB\n\", \$2/1024}' /proc/\$(cat /tmp/$kind.pid)/status"
  done
}
model 0 0
for kind in ${KINDS:-net node}; do port=5200; [ $kind = net ] || port=5300; docker exec $APP sh /load/serve.sh $kind $port; done
load "warm-up" ${WARM_USERS:-10}
load "the model answers at once" 1,10,50
model 200 15
load "200 ms to the first token, 15 ms between 30 tokens" "${LEVELS:-1,10,50,100,200,400}"
