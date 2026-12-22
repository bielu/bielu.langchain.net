# serve.sh <net|node> <port>: starts a service and prints when it is healthy and when its first answer is complete, and its memory
kind=$1 port=$2 start=$(date +%s%N)
ms() { echo $((($(date +%s%N) - start) / 1000000)); }
if [ $kind = net ]; then
  cd /app && ConnectionStrings__chat="Endpoint=${OLLAMA:-http://127.0.0.1:11434};Model=${MODEL:-qwen2.5:1.5b}" Logging__LogLevel__Default=Warning ASPNETCORE_URLS=http://0.0.0.0:$port dotnet Bielu.LangChain.ApiService.dll > /tmp/$kind.log 2>&1 &
else
  cd /tmp/node && OLLAMA=${OLLAMA:-http://127.0.0.1:11434} PORT=$port node node-service.mjs > /tmp/$kind.log 2>&1 &
fi
pid=$!
until curl -s -o /dev/null http://127.0.0.1:$port/messages/human; do sleep 0.02; done
healthy=$(ms)
curl -s -o /tmp/$kind.first -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"hello"}]}' http://127.0.0.1:$port/chat
echo "$kind: up after $healthy ms, first answer after $(ms) ms, $(awk '/VmRSS/ {printf "%d MB", $2/1024}' /proc/$pid/status)"
echo $pid > /tmp/$kind.pid
