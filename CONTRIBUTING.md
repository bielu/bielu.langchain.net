# Contributing

Issues and pull requests are welcome. This is an early proof of concept; read [PLAN.md](PLAN.md) first.

## Prerequisites

- .NET SDK 10.0 or later
- Docker
- Git

## Build and test

```sh
sh build/build-langchain.sh                    # once, and after changing the build or the facade
dotnet build src/Bielu.LangChain.slnx
dotnet test src/Bielu.LangChain.slnx
dotnet format src/Bielu.LangChain.slnx         # CI fails on unformatted code
```

## Pull requests

Open them against `main`. A change that depends on an open pull request is stacked: branch from its branch and target it, so each pull request shows only its own changes. Compiler bugs belong in [TsClr](https://github.com/davidwhitney/TsClr): one fix per branch on the fork, with a test that fails without it, listed in [docs/tsclr-fixes.md](docs/tsclr-fixes.md). Ask before opening a pull request upstream.

There is no release process yet, so no changesets are needed.
