# AGENTS.md

Guidance for AI coding agents. Humans should also read [CONTRIBUTING.md](./CONTRIBUTING.md).

## What this project is

An attempt to compile the LangChain.js SDK to .NET with TsClr and offer it as a library. See [PLAN.md](./PLAN.md) for what works and what does not.

## Layout

| Path | Purpose |
|------|---------|
| `src/Bielu.LangChain` | C# wrapper, one folder per feature (`Runtime`, `Messages`, `Chains`, `Prompts`, `Models`, `Parsers`, `Tools`); `typescript/` is the facade, split the same way, compiled with the SDK from npm |
| `src/Bielu.LangChain.Extensions.AI` | Optional package for Microsoft.Extensions.AI (`IChatClient`, `AIFunction`); `src/Bielu.LangChain` must not reference that |
| `src/Bielu.LangChain.OpenAI`, `.Anthropic` | Optional packages: a `CompiledModel` for `ChatOpenAI` or `ChatAnthropic`, and `typescript/`, the entry of its DLL (`LangChain.<name>.Compiled.dll`), compiled against the core DLL in the same build |
| `src/Bielu.LangChain.Engine` | The JavaScript thread; loaded once per thread, with its own copy of the compiled DLLs |
| `src/Bielu.LangChain.Tests`, `.Extensions.AI.Tests`, `.OpenAI.Tests`, `.Anthropic.Tests` | xUnit and Shouldly tests; a provider's run against a stand-in server for its service |
| `src/Bielu.LangChain.ApiService`, `.Web`, `.AppHost`, `.ServiceDefaults` | Example application on .NET Aspire: an API service that runs an agent, a Blazor chat page, and Ollama for the model |
| `build/` | Docker build of the compiled DLL; `build/Dockerfile` pins the TsClr and LangChain commits |
| `build/report/` | `sh build/report/run.sh` regenerates `docs/build-report.md` |
| `build/conformance/` | LangChain's own unit tests, run in Node and compiled, compared (`docs/conformance.md`) |
| `build/providers/` | Experiment: OpenAI, Anthropic and MCP packages as DLLs of their own |
| `examples/` | Runnable examples |
| `spike/` | Throwaway experiments and probes |
| `docs/` | Findings log |

## Conventions

- Target `net11.0`; shared properties are in `src/Directory.Build.props`.
- Package versions live in `Directory.Packages.props`; no `Version` attribute on references.
- `Bielu.StaticCode.Analyzers` runs on every project.
- Nothing is published. Do not add packing or publishing without being asked.
- Do not commit compiled output (`artifacts/`): TsClr has no licence file.
- Move the pinned compiler commit only after tests and examples pass.
- A copy of the JavaScript runtime is bound to one thread and has a load context of its own; all calls go through `LangChainRuntime`. Only `src/Bielu.LangChain.Engine` names types of `TsClr.Runtime`; the library passes it .NET types and loads it through `EngineLoadContext`.
- Organise by feature, not by kind: a new capability gets its own folder in the library, in the facade and in the tests, and a public type gets its own file.
