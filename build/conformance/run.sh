#!/bin/sh
# Runs one test file of @langchain/core in Node and in the compiled assembly, and prints where they differ.
#   sh build/conformance/run.sh messages/tests/base_message.test.ts
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker run --rm --memory 8g -v "$ROOT/build:/build:ro" -v "$ROOT/spike/load:/load:ro" -v "$ROOT/build/conformance:/conformance:ro" ${PACKAGE:+-e PACKAGE=$PACKAGE} ${TSCLR:+-v "$TSCLR:/local:ro"} \
  bielu-langchain-build bash /conformance/in-container.sh "$1"
