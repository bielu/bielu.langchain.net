#!/bin/sh
# Compiles every file of the dependency graph as one assembly, without links between
# packages, and prints the cost. Needs the build image (sh build/report/run.sh makes it).
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker run --rm --memory 8g -v "$ROOT/build:/build:ro" -v "$ROOT/spike/graph:/one:ro" \
  bielu-langchain-build bash /one/in-container.sh
