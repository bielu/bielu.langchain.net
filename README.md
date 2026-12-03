# bielu.langchain.net

[![CI](https://github.com/bielu/bielu.langchain.net/actions/workflows/ci.yml/badge.svg)](https://github.com/bielu/bielu.langchain.net/actions/workflows/ci.yml)

An experiment: can [LangChain.js](https://github.com/langchain-ai/langchainjs) be compiled into a .NET library with [TsClr](https://github.com/davidwhitney/TsClr)?

**Status: early proof of concept.** C# can create a LangChain `HumanMessage` through the compiled code. All of `@langchain/core` also assembles into a DLL, but most of it has never been run. Do not use this as a library.

## Run it

Needs Docker and the .NET 10 SDK.

```sh
sh build/build-langchain.sh                # compiles LangChain.js into artifacts/langchain/
cd src
dotnet run --project Bielu.LangChain.AppHost
```

Then open `/messages/human?content=hi` on the `apiservice` resource (`http://localhost:5151` by default):

```json
{"type":"human","content":"hi","text":"hi"}
```

## Layout

| Path | Contents |
|---|---|
| `src/Bielu.LangChain` | C# wrapper over the compiled code, and its [TypeScript facade](src/Bielu.LangChain/typescript/dotnet_exports.ts) |
| `src/Bielu.LangChain.ApiService` | Minimal API using the wrapper |
| `src/Bielu.LangChain.AppHost`, `...ServiceDefaults` | .NET Aspire host and shared defaults |
| `build/` | Docker build of the compiled DLL |
| `examples/` | Console programs: [HumanMessage](examples/human-message/), [PromptTemplate](examples/prompt-template/) |
| `spike/` | Experiments and probe programs |
| [PLAN.md](PLAN.md) | Plan: compile the whole SDK |
| [docs/findings-log.md](docs/findings-log.md) | Findings so far |

## Limits

- The wrapper exposes one function. Each new LangChain feature needs a function in the facade and a C# method, and values cross the boundary as strings.
- Calls run one at a time on a single thread, one runtime per process.
- npm dependencies of LangChain (`zod`, `p-queue` and others) have not been compiled.
- The build uses a [TsClr fork](https://github.com/bielu/TsClr/tree/feature/lower-async) with fixes that are not merged upstream.

## Third-party code

This repository is [MIT licensed](LICENSE). It does not include TsClr or LangChain.js source; the build clones them inside Docker, and `artifacts/` is not committed. LangChain.js is MIT licensed. TsClr has no license file (its `package.json` says ISC), so check with its author before distributing built binaries.
