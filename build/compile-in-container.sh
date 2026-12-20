# Runs inside the build image. $1 = entry file (copied into langchain-core/src),
# $2 = assembly name, $3 = Library or Exe. Output lands in /out.
set -e
cd /work/tsclr
SRC=/work/langchainjs/libs/langchain-core/src
cp "$1" "$SRC/$(basename "$1")"
cp /build/compile.ts ./compile-langchain.ts
NODE_OPTIONS=--max-old-space-size=2048 node -r ./src/TsClr/register.cjs compile-langchain.ts "$SRC/$(basename "$1")" /tmp/il "$2" "$3"
cd /tmp/il
dotnet build "$2.ilproj" -c Release -v q > build.txt 2>&1 || { echo "ASSEMBLY FAILED"; grep error build.txt | sed 's/\[.*//' | sort -u | head -20; exit 1; }
cp bin/Release/net11.0/*.dll tsclr.imports.json /out/
cp tsclr.imports.json bin/Release/net11.0/
cp /work/tsclr/src/TsClr.Extensions.PackageShims/bin/Release/net11.0/*.dll /out/
