#!/bin/sh
# Host side: builds the image if needed and runs the example in it.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker build -q -t bielu-langchain-build -f build/Dockerfile build
docker run --rm --memory 3g -v "$ROOT/build:/build:ro" -v "$ROOT/examples/prompt-template:/example:ro" \
  -v /out bielu-langchain-build bash /example/run.sh
