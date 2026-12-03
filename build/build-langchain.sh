#!/bin/sh
# Builds LangChain.Core.Compiled.dll in Docker and copies it to artifacts/langchain/.
set -e
cd "$(dirname "$0")/.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker build -q -t bielu-langchain-build -f build/Dockerfile build
rm -rf artifacts/langchain && mkdir -p artifacts/langchain
# The output is copied out afterwards: a mounted folder is not writable by the
# container's user on Linux hosts.
CONTAINER=$(docker create --memory 3g \
  -v "$ROOT/build:/build:ro" \
  -v "$ROOT/src/Bielu.LangChain/typescript:/entry:ro" \
  bielu-langchain-build bash /build/compile-in-container.sh /entry/dotnet_exports.ts LangChain.Core.Compiled Library)
trap 'docker rm -f "$CONTAINER" >/dev/null' EXIT
docker start --attach "$CONTAINER"
docker cp "$CONTAINER:/out/." artifacts/langchain/
ls artifacts/langchain
