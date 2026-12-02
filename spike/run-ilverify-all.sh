# ilverify every /probes/*.ts, compiled without Babel.
export DOTNET_CLI_HOME=/tmp/dh DOTNET_ROLL_FORWARD=Major
dotnet tool install --tool-path /tmp/tools dotnet-ilverify --version 9.0.0 >/dev/null 2>&1 || exit 1
rt=$(dirname $(find / -name System.Private.CoreLib.dll 2>/dev/null | grep -m1 shared))
for f in /probes/*.ts; do n=$(basename $f .ts); cp $f /tmp/$n.ts; rm -rf .out
  out=$(timeout 100 npx ts-node src/TsClr/cli.ts run /tmp/$n.ts 2>&1 | grep -vE "^\[tsclr\]|^---$|^\s+at " | head -3)
  dll=$(find .out/bin -name "$n.dll" | head -1)
  echo "=== $n: $(echo $out | cut -c1-150)"
  [ -n "$dll" ] && /tmp/tools/ilverify $dll -r "$rt/*.dll" -r "$(dirname $dll)/TsClr*.dll" -s System.Private.CoreLib 2>&1 | grep Error | sed -E 's/\[IL\]: Error //; s/\[[^]]*\.dll : [^:]*::/[/; s/\[TsClr.Runtime\]TsClr.Runtime.CilBinding.//g' | cut -c1-200
done
