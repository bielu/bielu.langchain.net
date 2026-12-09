#!/bin/sh
# Every test file of @langchain/core, in Node and in the compiled assembly. TSCLR=<TsClr checkout> tries that working copy.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker run --rm --memory 8g -v "$ROOT/build:/build:ro" -v "$ROOT/spike/load:/load:ro" -v "$ROOT/build/conformance:/conformance:ro" ${TSCLR:+-v "$TSCLR:/local:ro"} ${ONLY:+-e ONLY=$ONLY} \
  bielu-langchain-build bash /conformance/batch.sh
