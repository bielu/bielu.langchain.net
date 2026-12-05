FROM node:24-bookworm-slim AS node
FROM mcr.microsoft.com/dotnet/sdk:10.0
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm  && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx  && apt-get update && apt-get install -y --no-install-recommends git ca-certificates  && useradd -m build && mkdir /work /out && chown build /work /out
USER build
WORKDIR /work
# TsClr fork: fixes not yet merged upstream, --lower-async, and the proof of concept
# that runs a parent constructor on the subclass instance (poc/shared-construction)
ARG TSCLR_COMMIT=4fdbe14e36cf514650a808c083d266ea1deb6199
ARG LANGCHAIN_COMMIT=d3ab8fc
RUN git clone -q https://github.com/bielu/TsClr tsclr  && git -C tsclr checkout -q $TSCLR_COMMIT  && git clone -q https://github.com/langchain-ai/langchainjs langchainjs  && git -C langchainjs checkout -q $LANGCHAIN_COMMIT  && cd tsclr && npm install --ignore-scripts --no-audit --no-fund  && dotnet build src/TsClr.Extensions.PackageShims/TsClr.Extensions.PackageShims.csproj -c Release -v q
