# Host side, from spike/: runs the shared-construction test against tsclr-babel.
export MSYS_NO_PATHCONV=1; H=$(pwd -W)
docker run --rm --memory 3g --cap-drop ALL -v "$H/../tsclr-babel:/local:ro" -v "$H/with-local.sh:/w.sh:ro" -v "$H/local-runtime.sh:/local-runtime.sh:ro" tsclr-spike timeout 400 bash /w.sh 'npx vitest run test/e2e/shared-construction.test.ts; npx tsc --noEmit -p . | grep -E "emit/"' 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E -A14 "error CS|Run failed|Build failed|AssertionError|Tests |emit/.*error" | head -50 | cut -c1-220
