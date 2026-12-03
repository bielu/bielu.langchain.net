#!/bin/sh
# Builds LangChain.Core.Compiled.dll in Docker and copies it to artifacts/langchain/.
set -e
cd "$(dirname "$0")/.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker build -q -t bielu-langchain-build -f build/Dockerfile build
rm -rf artifacts/langchain && mkdir -p artifacts/langchain
docker run --rm --memory 3g \
  -v "$ROOT/build:/build:ro" \
  -v "$ROOT/src/Bielu.LangChain/typescript:/entry:ro" \
  -v "$ROOT/artifacts/langchain:/out" \
  bielu-langchain-build bash /build/compile-in-container.sh /entry/dotnet_exports.ts LangChain.Core.Compiled Library
ls artifacts/langchain
