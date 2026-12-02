cd /work/tsclr
for f in /probes/*.ts; do n=$(basename $f .ts); mkdir -p /tmp/b; node /babel-pre.js $f /tmp/b/$n.ts
  echo "=== $n"; echo "--- node"; node --experimental-transform-types --no-warnings $f 2>&1 | head -12
  echo "--- babel+tsclr"; rm -rf .out; timeout 100 npx ts-node src/TsClr/cli.ts run /tmp/b/$n.ts 2>&1 | grep -vE "^\[tsclr\]|^---$" | head -14 | cut -c1-200
done
