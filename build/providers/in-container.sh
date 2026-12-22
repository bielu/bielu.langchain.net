# Builds the core DLL and one DLL for each provider that links to it, and runs the check of each: in Node, with the core and
# native code for this platform, and compares. Runs in the build image; $1 = the facade of the product (TypeScript).
# Output: /tmp/providers with the sizes and times printed. PROVIDERS="openai anthropic mcp"; TOGETHER=1 puts them in the core DLL.
set -e
OUT=/tmp/providers; rm -rf $OUT; mkdir -p $OUT/il $OUT/dll $OUT/native
MODULES=/tmp/sdk/node_modules
sh /build/report/install-sdk.sh /build/providers
mkdir -p $MODULES/_app $MODULES/_check
echo '{ "name": "_app", "version": "0.0.0", "type": "module" }' > $MODULES/_app/package.json
cp /build/providers/check/*.mjs $MODULES/_check/
echo '{ "name": "_check", "version": "0.0.0", "type": "module" }' > $MODULES/_check/package.json
node /build/product/transpile.mjs /work/tsclr/node_modules/typescript "$1" $MODULES/_app/main.mjs
cd /work/tsclr
cp /build/product/compile.ts compile-core.ts; cp /build/providers/compile.ts compile-provider.ts
PACKAGES=$HOME/.nuget/packages
ILASM=$(ls -d "$PACKAGES"/runtime.*.microsoft.netcore.ilasm/*/runtimes/*/native/ilasm)
CROSSGEN=$(ls -d "$PACKAGES"/microsoft.netcore.app.crossgen2.*/*/tools/crossgen2)
FRAMEWORK=$(ls -d "$PACKAGES"/microsoft.netcore.app.runtime.linux-x64/*/runtimes/linux-x64/lib/net11.0)
SHIMS=/work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net11.0
cp $SHIMS/*.dll $OUT/dll/
now() { date +%s%N; }
lap() { echo "$1: $(( ($(now) - T) / 1000000 )) ms$2"; T=$(now); }
graph() { node --experimental-import-meta-resolve /build/report/graph.mjs /tmp/sdk /work/tsclr/node_modules/typescript $OUT/il/$1.md $OUT/il/$1.json $2; }
tsclr() { node --max-old-space-size=6000 --stack-size=4000 -r ./src/TsClr/register.cjs "$@"; }
assemble() { # <name>
  "$ILASM" -quiet -nologo -optimize -dll -output=$OUT/dll/$1.dll $OUT/il/$1.il > $OUT/il/$1.txt 2>&1 || { echo "ASSEMBLY FAILED"; grep -i error $OUT/il/$1.txt | sort -u | head; exit 1; }
}
precompile() { "$CROSSGEN" --targetos:linux --targetarch:x64 -O -r "$FRAMEWORK/*.dll" -r "$OUT/dll/*.dll" $OUT/dll/$1.dll -o $OUT/native/$1.dll > $OUT/il/$1-native.txt 2>&1 || { echo "PRECOMPILE FAILED"; grep -i error $OUT/il/$1-native.txt | head; exit 1; }; }
size() { echo ", $(stat -c %s $OUT/dll/$1.dll) bytes, native $(stat -c %s $OUT/native/$1.dll)"; }

T=$(now)
ENTRY=$MODULES/_app/main.mjs
if [ -n "$TOGETHER" ]; then
  { echo 'import "./main.mjs";'; for p in $PROVIDERS; do echo "export { run as $p } from \"../_check/$p.mjs\";"; done; } > $MODULES/_app/together.mjs
  ENTRY=$MODULES/_app/together.mjs
fi
graph core $ENTRY; lap "core: graph"
tsclr compile-core.ts /tmp/sdk $OUT/il/core.json $OUT/il; lap "core: compile"
assemble LangChain.Core.Compiled; lap "core: assemble"
precompile LangChain.Core.Compiled; precompile TsClr.Runtime; lap "core: precompile" "$(size LangChain.Core.Compiled)"
[ -n "$TOGETHER" ] && exit 0
for p in $PROVIDERS; do
  graph $p $MODULES/_check/$p.mjs; lap "$p: graph"
  tsclr compile-provider.ts /tmp/sdk $OUT/il/core.json $OUT/il/$p.json LangChain.$p.Compiled $OUT/il; lap "$p: compile"
  assemble LangChain.$p.Compiled; precompile LangChain.$p.Compiled; lap "$p: assemble, precompile" "$(size LangChain.$p.Compiled)"
done

cp -r /build/providers/check/host $OUT/host
dotnet build $OUT/host -c Release -v q -p:Compiled=$OUT/dll -o $OUT/run > $OUT/host.txt 2>&1 || { grep error $OUT/host.txt | sort -u | head; exit 1; }
cp $OUT/dll/*.dll $OUT/run/; cp -r $OUT/run $OUT/run-native; cp $OUT/native/*.dll $OUT/run-native/
rm -f $OUT/port; node /build/providers/check/server.mjs $OUT/port & SERVER=$!
trap 'kill $SERVER' EXIT
while [ ! -s $OUT/port ]; do sleep 0.1; done
export CHECK_PORT=$(cat $OUT/port)
for p in $PROVIDERS; do
  echo "import { run } from \"./$p.mjs\"; await run();" > $MODULES/_check/main-$p.mjs
  node $MODULES/_check/main-$p.mjs > $OUT/$p.node.txt 2> $OUT/$p.node.err
  for kind in run run-native; do
    timeout 60 dotnet $OUT/$kind/Host.dll LangChain.$p.Compiled > $OUT/$p.$kind.txt 2> $OUT/$p.$kind.err || true
    diff $OUT/$p.node.txt $OUT/$p.$kind.txt > $OUT/$p.diff && echo "$p, $kind: same as Node ($(wc -l < $OUT/$p.node.txt) lines); $(tr '\n' ';' < $OUT/$p.$kind.err | cut -c1-300)" || { echo "$p, $kind: DIFFERS"; head -20 $OUT/$p.diff; head -c 1500 $OUT/$p.$kind.err; }
  done
done
