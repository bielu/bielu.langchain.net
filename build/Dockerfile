FROM node:24-bookworm-slim AS node
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS base
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm  && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx  && apt-get update && apt-get install -y --no-install-recommends git ca-certificates  && useradd -m build && mkdir /work /out && chown build /work /out
USER build
WORKDIR /work

# Docker builds the stages below at the same time, and each again only when what it names changes.

# LangChain.js and LangGraph, for their tests and the examples. Fetched at one commit, not cloned with their history.
FROM base AS sources
ARG LANGCHAIN_COMMIT=d3ab8fcc4e430c463e8d681e85280de7855ea1fe
RUN git init -q langchainjs  && git -C langchainjs fetch -q --depth 1 https://github.com/langchain-ai/langchainjs $LANGCHAIN_COMMIT  && git -C langchainjs checkout -q FETCH_HEAD
# The commit tagged @langchain/langgraph@1.7.7, the version in build/report/package-lock.json
ARG LANGGRAPH_COMMIT=2143e1d58a7ff5de754d6c4944e66e64f92e100d
RUN git init -q langgraphjs  && git -C langgraphjs fetch -q --depth 1 https://github.com/langchain-ai/langgraphjs $LANGGRAPH_COMMIT  && git -C langgraphjs checkout -q FETCH_HEAD

# The npm packages to compile
FROM base AS packages
COPY --chown=build report/package.json report/package-lock.json report/install-sdk.sh /work/npm/
RUN sh /work/npm/install-sdk.sh

# The tools that make the DLL. Without this and the stage above every build downloads them, because it runs in a new container.
FROM base AS tools
COPY --chown=build product/tools /work/tools
RUN dotnet restore /work/tools/tools.ilproj --no-http-cache -v q && find ~/.nuget/packages -name "*.nupkg" -delete

# TsClr fork: fixes not yet merged upstream, --lower-async, and the proof of concept
# that runs a parent constructor on the subclass instance (poc/shared-construction)
FROM base AS compiler
ARG TSCLR_COMMIT=bd69691158f9070ee3bb18463741bf8d6ce58caa
RUN git init -q tsclr  && git -C tsclr fetch -q --depth 1 https://github.com/bielu/TsClr $TSCLR_COMMIT  && git -C tsclr checkout -q FETCH_HEAD  && cd tsclr && npm install --ignore-scripts --no-audit --no-fund  && dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q

FROM base
COPY --from=sources --chown=build /work/ /work/
COPY --from=packages --chown=build /tmp/sdk /tmp/sdk
COPY --from=tools --chown=build /work/tools /work/tools
COPY --from=tools --chown=build /home/build/.nuget /home/build/.nuget
COPY --from=compiler --chown=build /work/tsclr /work/tsclr
# A volume mounted here keeps the files Babel has rewritten (build/build-langchain.sh); it takes its owner from this folder
RUN mkdir -p /home/build/.cache/tsclr
ENV TSCLR_CACHE=/home/build/.cache/tsclr
