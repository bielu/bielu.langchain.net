# Host side, from the repo root: compiles $1/app.ts with the build image and runs it.
export MSYS_NO_PATHCONV=1; R=$(pwd -W)
docker build -q -t bielu-langchain-build -f build/Dockerfile build >/dev/null
docker run --rm --memory 3g -v "$R/build:/build:ro" -v "$R/$1:/example:ro" -v /out bielu-langchain-build bash -c 'bash /build/compile-in-container.sh /example/app.ts App Exe >/tmp/c.txt 2>&1 || { tail -20 /tmp/c.txt; exit 1; }; cd /tmp/il && timeout 60 dotnet bin/Release/net10.0/App.dll 2>&1 | head -30' 2>&1 | cut -c1-300 | head -40
