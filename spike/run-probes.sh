#!/bin/bash
# Runs each probe on Node (expected) and on TsClr (actual).
cp -r /probes /tmp/p
for f in /tmp/p/*.ts /tmp/p/*/main.ts; do
  n=${f#/tmp/p/}
  echo "=================== $n"
  echo "--- node"; (cd "$(dirname $f)" && timeout 60 node --experimental-transform-types --no-warnings "$f" 2>&1 | head -20)
  echo "--- tsclr"; rm -rf /work/tsclr/.out
  (cd /work/tsclr && timeout 200 npx ts-node src/TsClr/cli.ts run "$f" > /tmp/o.txt 2>&1; echo "[exit $?]" >> /tmp/o.txt)
  head -c 2500 /tmp/o.txt; tail -n 3 /tmp/o.txt
done
