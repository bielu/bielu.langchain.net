# Checks the built-in --lower-async step: new test, type check, then every async probe against Node.
cd /work/tsclr


for f in /probes-async/*.ts /probes-agen/*.ts /probes-done/*.ts; do
  echo "=== $f"; node --experimental-transform-types --no-warnings $f > /tmp/n.txt 2>&1
  rm -rf .out; timeout 150 npx ts-node src/TsClr/cli.ts run --lower-async $f 2>&1 | grep -vE "^\[tsclr\]|^---$|^ +Type .*call signatures" > /tmp/t.txt
  if diff -q <(sed '/^$/d' /tmp/n.txt) <(sed '/^$/d' /tmp/t.txt) >/dev/null; then echo SAME; else echo "--- node"; head -8 /tmp/n.txt; echo "--- tsclr"; head -12 /tmp/t.txt | cut -c1-200; fi
done
