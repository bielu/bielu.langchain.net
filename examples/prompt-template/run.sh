# Runs inside the build image: compiles app.ts with LangChain.js into an executable and runs it.
set -e
bash /build/compile-in-container.sh /example/app.ts PromptTemplate Exe
echo "--- run"
cd /tmp/il
timeout 60 dotnet bin/Release/net10.0/PromptTemplate.dll
