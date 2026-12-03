#!/bin/bash
# Host side, from spike/: runs examples/human-message with the TsClr worktree given as $1.
export MSYS_NO_PATHCONV=1
H=$(pwd -W)
docker run --rm --memory 3g --cap-drop ALL -e NODE_PATH=/work/babel/node_modules \
  -v "$H/../${1:-tsclr-babel}:/local:ro" -v "$H/with-local.sh:/w.sh:ro" -v "$H/local-runtime.sh:/local-runtime.sh:ro" \
  -v "$H/../examples/human-message:/example:ro" babel-spike timeout 500 bash /w.sh 'bash /example/run.sh'
