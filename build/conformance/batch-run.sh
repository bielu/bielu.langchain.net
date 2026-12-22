#!/bin/sh
# Every test file of a package (PACKAGE=core, langgraph, checkpoint, openai, anthropic or mcp; default core), in Node and in the compiled assembly. TSCLR=<TsClr checkout> tries that working copy.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
# The tests of the providers use fetch stand-ins and local servers. Should one get past them, it finds no service and no key
docker run --rm $DOCKER_ARGS --add-host api.openai.com:127.0.0.1 --add-host api.anthropic.com:127.0.0.1 -v bielu-langchain-cache:/home/build/.cache/tsclr --memory ${DOCKER_MEMORY:-8g} -v "$ROOT/build:/build:ro" -v "$ROOT/spike/load:/load:ro" -v "$ROOT/build/conformance:/conformance:ro" ${TSCLR:+-v "$TSCLR:/local:ro"} ${PACKAGE:+-e PACKAGE=$PACKAGE} ${TEST_MS:+-e TEST_MS=$TEST_MS} ${IDLE_SEC:+-e IDLE_SEC=$IDLE_SEC} ${ONLY:+-e ONLY=$ONLY} ${DETAIL:+-e DETAIL=$DETAIL} ${JOBS:+-e JOBS=$JOBS} ${PARTS:+-e PARTS=$PARTS} ${MEM_MB:+-e MEM_MB=$MEM_MB} ${FILES:+-e FILES=$FILES} ${NOTOTAL_LINES:+-e NOTOTAL_LINES=$NOTOTAL_LINES} ${NOTOTAL_WIDTH:+-e NOTOTAL_WIDTH=$NOTOTAL_WIDTH} \
  ${IMAGE:-bielu-langchain-build} bash /conformance/batch.sh
