#!/bin/sh
# Compiles the whole LangChain SDK in Docker and writes the reports in docs/.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker build -q -t bielu-langchain-build -f build/Dockerfile build
CONTAINER=$(docker create --memory 7g -v "$ROOT/build:/build:ro" \
  -v "$ROOT/PLAN.md:/plan/PLAN.md:ro" -v "$ROOT/docs/measured.json:/plan/measured.json:ro" \
  bielu-langchain-build bash /build/report/run-in-container.sh)
trap 'docker rm -f "$CONTAINER" >/dev/null' EXIT
docker start --attach "$CONTAINER"
docker cp "$CONTAINER:/out/build-report.md" docs/build-report.md
docker cp "$CONTAINER:/out/dependency-graph.md" docs/dependency-graph.md
docker cp "$CONTAINER:/out/progress.svg" docs/progress.svg
