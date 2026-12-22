#!/bin/sh
# Builds LangChain.Core.Compiled.dll in Docker and copies it to artifacts/langchain/.
# Each step prints how long it took. PROFILE=1 also writes a CPU profile of the compiler to artifacts/langchain/profile;
# read it with: node build/product/analyze-profile.mjs artifacts/langchain/profile/<file>.cpuprofile
# PLATFORMS="win-x64 linux-x64" (the default) are the platforms to precompile for; PLATFORMS="" skips it.
# PROVIDERS="OpenAI Anthropic" (the default) are the provider DLLs to build with it; PROVIDERS="" builds the core alone.
# Files Babel has rewritten are kept in the Docker volume bielu-langchain-cache; it can be removed at any time.
set -e
cd "$(dirname "$0")/.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker build -q -t bielu-langchain-build -f build/Dockerfile build
rm -rf artifacts/langchain && mkdir -p artifacts/langchain
# The output is copied out afterwards: a mounted folder is not writable by the
# container's user on Linux hosts.
CONTAINER=$(docker create --memory 7g ${PROFILE:+-e PROFILE=1} ${PLATFORMS+-e "PLATFORMS=$PLATFORMS"} ${PROVIDERS+-e "PROVIDERS=$PROVIDERS"} \
  -v bielu-langchain-cache:/home/build/.cache/tsclr \
  -v "$ROOT/build:/build:ro" \
  -v "$ROOT/src/Bielu.LangChain/typescript:/entry:ro" \
  -v "$ROOT/src/Bielu.LangChain.OpenAI/typescript:/providers/OpenAI:ro" \
  -v "$ROOT/src/Bielu.LangChain.Anthropic/typescript:/providers/Anthropic:ro" \
  bielu-langchain-build bash /build/product/in-container.sh /entry/dotnet_exports.ts)
trap 'docker rm -f "$CONTAINER" >/dev/null' EXIT
docker start --attach "$CONTAINER"
docker cp "$CONTAINER:/out/." artifacts/langchain/
ls artifacts/langchain
