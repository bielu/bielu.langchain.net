#!/bin/sh
# Compiles the linked dependency graph as a program and runs its module initialisers,
# to show the first module that fails to load. Needs the build image.
# TSCLR=<TsClr checkout> tries that working copy instead of the pinned compiler.
# APP=<file.mjs> adds a program to the assembly and compares its output with Node's.
set -e
cd "$(dirname "$0")/../.."
ROOT=$(pwd -W 2>/dev/null || pwd)
export MSYS_NO_PATHCONV=1
docker run --rm --memory 8g -v "$ROOT/build:/build:ro" -v "$ROOT/spike/load:/load:ro" \
  ${TSCLR:+-v "$TSCLR:/local:ro"} ${APP:+-v "$ROOT/$APP:/app.mjs:ro"} \
  bielu-langchain-build bash /load/in-container.sh
