FROM node:24-bookworm-slim AS node
FROM mcr.microsoft.com/dotnet/sdk:11.0
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm  && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx  && apt-get update && apt-get install -y --no-install-recommends git ca-certificates  && useradd -m build && mkdir /work /out && chown build /work /out
USER build
WORKDIR /work
# TsClr fork: fixes not yet merged upstream, --lower-async, and the proof of concept
# that runs a parent constructor on the subclass instance (poc/shared-construction)
# LangChain.js has a layer of its own, because it is large and the compiler pin moves often.
# Both are fetched at one commit, not cloned with their history.
ARG LANGCHAIN_COMMIT=d3ab8fcc4e430c463e8d681e85280de7855ea1fe
RUN git init -q langchainjs  && git -C langchainjs fetch -q --depth 1 https://github.com/langchain-ai/langchainjs $LANGCHAIN_COMMIT  && git -C langchainjs checkout -q FETCH_HEAD
# The LangGraph tests (build/conformance): the commit tagged @langchain/langgraph@1.7.7, the version in build/report/package-lock.json
ARG LANGGRAPH_COMMIT=2143e1d58a7ff5de754d6c4944e66e64f92e100d
RUN git init -q langgraphjs  && git -C langgraphjs fetch -q --depth 1 https://github.com/langchain-ai/langgraphjs $LANGGRAPH_COMMIT  && git -C langgraphjs checkout -q FETCH_HEAD
ARG TSCLR_COMMIT=53a4733e8204526f3e407eb357cf933fbd000387
RUN git init -q tsclr  && git -C tsclr fetch -q --depth 1 https://github.com/bielu/TsClr $TSCLR_COMMIT  && git -C tsclr checkout -q FETCH_HEAD  && cd tsclr && npm install --ignore-scripts --no-audit --no-fund  && dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q
# A volume mounted here keeps the files Babel has rewritten (build/build-langchain.sh); it takes its owner from this folder
RUN mkdir -p /home/build/.cache/tsclr
ENV TSCLR_CACHE=/home/build/.cache/tsclr
