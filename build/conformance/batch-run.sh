#!/bin/sh
# Every test file of a package (PACKAGE=core, langgraph or checkpoint; default core), in Node and in the compiled assembly. TSCLR=<TsClr checkout> tries that working copy.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker run --rm -v bielu-langchain-cache:/home/build/.cache/tsclr --memory ${DOCKER_MEMORY:-8g} -v "$ROOT/build:/build:ro" -v "$ROOT/spike/load:/load:ro" -v "$ROOT/build/conformance:/conformance:ro" ${TSCLR:+-v "$TSCLR:/local:ro"} ${PACKAGE:+-e PACKAGE=$PACKAGE} ${TEST_MS:+-e TEST_MS=$TEST_MS} ${IDLE_SEC:+-e IDLE_SEC=$IDLE_SEC} ${ONLY:+-e ONLY=$ONLY} ${DETAIL:+-e DETAIL=$DETAIL} ${JOBS:+-e JOBS=$JOBS} ${PARTS:+-e PARTS=$PARTS} ${MEM_MB:+-e MEM_MB=$MEM_MB} ${FILES:+-e FILES=$FILES} ${NOTOTAL_LINES:+-e NOTOTAL_LINES=$NOTOTAL_LINES} ${NOTOTAL_WIDTH:+-e NOTOTAL_WIDTH=$NOTOTAL_WIDTH} \
  bielu-langchain-build bash /conformance/batch.sh
