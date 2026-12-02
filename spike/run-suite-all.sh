#!/bin/bash
# Host script (run from spike/): full suite for the base and each fix branch, one container at a time.
set -u
export MSYS_NO_PATHCONV=1
run() { # label mode worktree
  docker run --rm --name "suite-$1" --memory 1700m --cap-drop ALL -v "$(pwd -W)/../$3:/local:ro" \
    -v "$(pwd -W)/run-suite.sh:/s.sh:ro" -v "$(pwd -W)/local-runtime.sh:/local-runtime.sh:ro" tsclr-spike timeout 3600 bash /s.sh "$2" > "suite-results-$1.txt" 2>&1
  echo "$1 exit $?: $(head -1 "suite-results-$1.txt")"
}
run base base tsclr
run nfe fix tsclr-nfe
run computed fix tsclr
