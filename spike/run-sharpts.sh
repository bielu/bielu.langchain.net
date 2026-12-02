#!/bin/bash
S=/work/sharpts-tool/sharpts
$S --version; $S --help | head -30
cp -r /probes /tmp/p
for f in /tmp/p/*.ts /tmp/p/09-same-filenames/main.ts; do
  n=${f#/tmp/p/}; o=/tmp/out-$(basename $f .ts); mkdir -p $o
  echo "=== $n"; (cd $(dirname $f) && timeout 90 $S --compile "$f" -o $o/app.dll 2>&1 | head -6; [ -f $o/app.dll ] && timeout 60 dotnet $o/app.dll 2>&1 | head -10)
done
