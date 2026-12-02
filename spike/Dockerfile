FROM node:24-bookworm-slim AS node
FROM mcr.microsoft.com/dotnet/sdk:10.0
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s /usr/local/lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
 && useradd -m spike && mkdir /work && chown spike /work
USER spike
WORKDIR /work
RUN git clone https://github.com/davidwhitney/TsClr tsclr \
 && git -C tsclr checkout b9cc2d5 \
 && cd tsclr && npm ci --ignore-scripts \
 && for p in TsClr.Runtime TsClr.Node TsClr.Extensions.PackageShims; do dotnet build src/$p/$p.csproj -c Debug -v q || exit 1; done
