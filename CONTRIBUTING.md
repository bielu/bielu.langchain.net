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

Open them against `main`. Compiler bugs belong in [TsClr](https://github.com/davidwhitney/TsClr): one fix per branch, with a test that fails without it.

There is no release process yet, so no changesets are needed.
