# usage (inside babel-spike, from /work/tsclr): ilverify the assembly built from /probes/$1
export DOTNET_CLI_HOME=/tmp/dh
export DOTNET_ROLL_FORWARD=Major
dotnet tool install --tool-path /tmp/tools dotnet-ilverify --version 9.0.0 >/dev/null || exit 1
n=${1%.ts}; node /babel-pre.js /probes/$n.ts /tmp/$n.ts
npx ts-node src/TsClr/cli.ts run /tmp/$n.ts >/dev/null 2>&1
dll=$(find .out/bin -name "$n.dll" | head -1); d=$(dirname $dll)
rt=$(dirname $(find / -name System.Private.CoreLib.dll 2>/dev/null | grep -m1 shared))
/tmp/tools/ilverify $dll -r "$rt/*.dll" -r "$d/TsClr*.dll" -s System.Private.CoreLib | head -40
