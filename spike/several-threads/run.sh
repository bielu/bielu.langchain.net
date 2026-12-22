# Inside the build image, in a folder with this repository's src, artifacts and spike. $1 = folder of the older library to compare with (optional).
# 1, 2, 4 and 8 threads with both garbage collectors, the same number of processes with one thread each, and the older library.
set -e
cd "$(dirname "$0")"
WARM=${WARM:-10} SECONDS_=${SECONDS_:-6} LOAD=${LOAD:-4}
dotnet build -c Release -v q -o /tmp/several/new > /tmp/several-build.txt 2>&1 || { tail -5 /tmp/several-build.txt; exit 1; }
[ -n "$1" ] && { dotnet build "$1/spike/several-threads" -c Release -v q -p:OneThread=1 -o /tmp/several/old > /tmp/several-build.txt 2>&1 || { tail -5 /tmp/several-build.txt; exit 1; }; }
for round in 1 2; do
  [ -n "$1" ] && echo "old $(/tmp/several/old/several-threads 1 $WARM $SECONDS_ $LOAD)"
  for n in 1 2 4 8; do
    echo "workstation $(DOTNET_gcServer=0 /tmp/several/new/several-threads $n $WARM $SECONDS_ $LOAD)"
    echo "server $(DOTNET_gcServer=1 /tmp/several/new/several-threads $n $WARM $SECONDS_ $LOAD)"
    [ $n = 1 ] && continue
    rm -f /tmp/process-*; for i in $(seq $n); do /tmp/several/new/several-threads 1 $WARM $SECONDS_ $LOAD > /tmp/process-$i & done; wait
    node -e 'const r=process.argv.slice(1).map(f=>JSON.parse(require("fs").readFileSync(f)));const s=k=>Math.round(r.reduce((a,x)=>a+x[k],0)*10)/10;console.log("processes",JSON.stringify({processes:r.length,chainPerSecond:s("chainPerSecond"),agentPerSecond:s("agentPerSecond"),memoryMb:s("memoryMb"),busyMemoryMb:s("busyMemoryMb")}))' /tmp/process-*
  done
done
