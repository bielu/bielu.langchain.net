# Phase 0 experiments

Everything third-party is cloned, built and run inside the container. Run from this folder in Git Bash.

    docker build -t tsclr-spike .
    docker build -t sharpts-spike -f Dockerfile.sharpts .
    export MSYS_NO_PATHCONV=1
    run() { docker run --rm --cap-drop ALL --security-opt no-new-privileges -v "$(pwd -W)/probes:/probes:ro" -v "$(pwd -W)/$2:/run.sh:ro" $1 bash /run.sh; }
    run tsclr-spike run-probes.sh             # language probes: Node vs TsClr
    run tsclr-spike run-packages.sh           # real packages (its last step, vitest, does not finish in 10 min)
    run tsclr-spike run-deeper.sh             # zod and langchain-core errors, test262 sample
    run sharpts-spike run-sharpts.sh          # language probes with SharpTS
    run sharpts-spike run-sharpts-packages.sh # real packages with SharpTS

npm package versions of transitive dependencies are not locked.
