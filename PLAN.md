# Plan: compile the whole LangChain SDK for .NET

Updated 2026-12-19. History and evidence: [docs/findings-log.md](docs/findings-log.md).

## Goal

Compile all of the LangChain.js SDK with [TsClr](https://github.com/davidwhitney/TsClr) and offer it as a .NET library, with enough working to build a full agent in the example project.

## Where we are

| Works | Evidence |
|---|---|
| `HumanMessage`, called from C# through Aspire | `src/`, `examples/human-message/` |
| `PromptTemplate` formatting, as a console program | `examples/prompt-template/` |
| `@langchain/core` source assembles into a DLL (241 files). Assembling is not running | `spike/run-core.sh` |

Not working or never tried in the product DLL: model calls over the network, tools, `langchain` agents, LangGraph.

**Build level** ([report](docs/build-report.md)): all 1,088 published files compile and assemble, and all 21 packages assemble as a whole, each on its own. Nine files, in `langsmith`, `langgraph-sdk` and `langchain`, rely on stand-ins: dynamic `import()` rejects and `import.meta.url` is a placeholder. In that report each package stands alone.

**Dependency graph** ([report](docs/dependency-graph.md)): 674 files in 16 packages are reachable from the exports of `langchain` and `@langchain/core`, counting a [prelude](build/report/prelude.mjs) that brings in `web-streams-polyfill` for the runtime's stub streams. They compile and assemble as one assembly with all 2,221 `import` and `export from` statements and all 5 `require()` calls bound to their targets, and no missing export. One computed `import()` cannot be followed. The product DLL is built from the same graph plus the facade (675 files), as a library.

**Load level** (`sh spike/load/run.sh`): the initialisers of all 674 files run, and the program exits without error. That covers 14 of the 21 LangChain packages; the other 7 are not reachable from `langchain` and `@langchain/core`, so milestone 4 stays open until they load too. Running an initialiser is not proof of correct behaviour.

**Async, the public API and tools** (`dotnet test src/Bielu.LangChain.slnx`; `src/Bielu.LangChain.ApiService`): a chain is described in C# with `Prompt`, `ChatModel` and `StringParser`, composed with `Pipe`, and run with `InvokeAsync`, `BatchAsync` or `StreamAsync`. The model is an `IModelClient`, or any `IChatClient` through the optional `Bielu.LangChain.Extensions.AI`; its exceptions, cancellation and `ChatOptions` pass through unchanged, and any prefix of a chain can be run on its own. The worker thread runs the JavaScript event loop between calls, and JavaScript awaits C# tasks. The API service runs the chain behind two endpoints with a stand-in echo client. A model can be given tools in C# (`Tool`, or `AIFunction` through the optional package); its message then carries `ToolCalls`, and `ToolRunner` runs them. A model with tools streams its calls as tool call chunks. An `Agent` runs LangChain's `createAgent` over those and returns the whole conversation; `StreamAgentAsync` yields its messages as they are made: pieces of the answer, the calls, and each tool's result. Tested with fake clients; no network model yet. A model can also be a provider's `CompiledModel` (`OpenAIModel`, `AnthropicModel`): LangChain.js asks the service itself, which is tested against stand-in servers.

**Behaviour** (`sh spike/behave/run.sh`): a prompt → fake model → string parser program gives the same output as Node in all 8 of its steps, `invoke`, `batch` and `stream` of the whole chain included. It is one program with a fake model, run on the linked assembly. On the product DLL, a prompt → chat model → string parser chain runs with the model answered by a fake `IChatClient` (`ChatClientChainTests`); `batch` and `stream` through the chat model work there too (streaming from `IChatClient.GetStreamingResponseAsync`).

The `core` row in the table above is the TypeScript source at the commit pinned in `build/Dockerfile`, which the product DLL used to be built from; the examples still are. The product DLL now compiles the JavaScript published to npm, as the report does, so it carries the whole of `langchain` and `@langchain/core` with their dependencies.

## Scope

Assumed: the `langchain` package and everything it installs. Versions are pinned in `build/report/package-lock.json`:

| Package | JavaScript files | Clean on their own | Whole package |
|---|---|---|---|
| `@langchain/core` 1.5.1 | 324 | 324 | assembles |
| `langsmith` 0.14.3 | 297 | 297 | assembles, with stand-ins |
| `zod` 4.6.7 | 124 | 124 | assembles |
| `@langchain/langgraph-sdk` 1.17.0 | 104 | 104 | assembles, with stand-ins |
| `@langchain/langgraph` 1.7.7 | 92 | 92 | assembles |
| `langchain` 1.6.9 | 76 | 76 | assembles, with stand-ins |
| `@cfworker/json-schema` 4.1.7 | 18 | 18 | assembles |
| `@langchain/langgraph-checkpoint` 1.2.3 | 15 | 15 | assembles |
| 13 small packages | 38 | 38 | all assemble |

**Not in scope unless asked:** the 30-odd provider packages (`libs/providers`), `langchain-classic`, text splitters and MCP adapters. Models come from .NET through `IModelClient`, or `Microsoft.Extensions.AI`'s `IChatClient` with the optional package. Two provider packages are compiled, each into an optional package of its own: `@langchain/openai` (`Bielu.LangChain.OpenAI`) and `@langchain/anthropic` (`Bielu.LangChain.Anthropic`); MCP adapters compile too, see [build/providers](build/providers/README.md), but have no package.

## Definition of done

Each package passes three levels, and is only "done" at the third:

1. **Builds:** every file compiles and the DLL assembles.
2. **Loads:** all modules initialise.
3. **Behaves:** selected programs, and then the package's own unit tests, give the same results as Node.

## Milestones

| # | Milestone | Done when |
|---|---|---|
| 1 | **Whole-SDK build report** (done). `sh build/report/run.sh` compiles every package in scope and lists failures by cause | the report is in the repo and rerunnable |
| 2 | **npm package resolution** (done), in the report build. The build follows `import "zod"` and package `exports` maps, into one or several assemblies | the dependency graph of `langchain` is collected with nothing skipped |
| 3 | **Everything builds** (done), with stand-ins in nine files | level 1 for all packages |
| 4 | **Everything loads** (done). The dependency graph has every export of `langchain`, `@langchain/core`, `@langchain/langgraph`, its checkpoint and its SDK: 788 modules in 17 packages, and all of them initialise. Left out: the React bindings of the SDK (`@langchain/langgraph-sdk/react*`), which need `react` | level 2 for all packages |
| 5 | **Async from C#** (done). The wrapper runs the JavaScript event loop and returns `Task` | an async LangChain call is awaited from the API service (`/chains/topic`, `/chains/topic/stream`) |
| 6 | **Chains** (done), with a fake model, on the linked assembly | `prompt → fake model → output parser` matches Node, including streaming |
| 7 | **Real model** through `IChatClient` (done). Chains run with a fake client; the AppHost hosts Ollama with `qwen2.5:1.5b` and the API service uses it through OllamaSharp (the echo client is the fallback); `RealModelTests` run when `BIELU_OLLAMA_ENDPOINT` is set. Checked against `qwen2.5:1.5b`: in Docker, a chain answers and an agent runs a C# tool; under the AppHost, Aspire pulled the model and `/chains/topic` answered and `/chains/topic/stream` streamed | a real response reaches C# |
| 8 | **Tools** defined as C# delegates (done). `client.AsChatModel(tools: [...])` sends the client declarations only, and `ToolRunner` runs the model's calls through LangChain tools | a model calls one: a scripted client asks for a tool, the delegate runs with the parsed arguments, and the next request carries the result |
| 9 | **Agent** with `createAgent` and LangGraph (done). `client.AsAgent(tools)` runs LangChain's `createAgent` over an `IChatClient` and C# tools | an agent completes a tool loop: the model asks for a tool, the delegate runs, the model answers with its result (tested with a scripted client and with qwen2.5:1.5b; `StreamAgentAsync` streams it) |
| 10 | **Conformance** (done for `@langchain/core`). `build/conformance` runs unit tests in Node and compiled, and counts those that pass in Node: [1,495 of 1,495](docs/conformance.md) for `@langchain/core` with a wider stand-in for vitest (all 1,177 with the earlier one), 1,681 of 1,681 for LangGraph and 148 of 148 for its checkpoint package. The tests of `langchain`, the LangGraph SDK, `langsmith` and zod are not run yet | LangChain's unit tests run, with a tracked pass rate |
| 11 | **Chat example** on Aspire (done). `src/Bielu.LangChain.Web` is a Blazor page; the API service streams the agent at `POST /chat`; checked in a browser with `qwen2.5:1.5b`: the model called the add tool, and for a time question it answered without calling its tool. A Blazor chat page backed by the API service, which runs a LangChain agent over a real open source model (for example through Ollama, hosted by the AppHost, behind `IChatClient`) | a user chats in the browser, the model calls a C# tool, and the answer streams into the page |

Milestones 1 to 4 widen what compiles. Milestones 5 to 8 can proceed on `core` alongside them. Milestone 11 needs 7 (a real model), 8 (tools) and 9 (the agent). Streaming with tools is done.

## Known risks

- **Compiler maturity.** Every new area has exposed several TsClr bugs, some giving wrong values with no error ([known and unfixed](docs/tsclr-fixes.md#seen-not-fixed)). Loading is no proof of correct behaviour, hence level 3.
- **`AsyncLocalStorage`** is now in the runtime fork: queued callbacks carry the stores current when they were queued. It is tested on timers, microtasks, promise reactions and lowered `await`, but not yet under LangChain's own use of it.
- **Upstream.** 17 pull requests to TsClr are open with no response, so the work may stay on the fork. New fixes are kept there until approved to send ([list](docs/tsclr-fixes.md)).
- **Licence.** TsClr has no licence file. Settle this with its author before distributing binaries or publishing a package.
- **Effort.** Months, not days. The build report shows building is a short list of causes; loading and behaving are still unmeasured and are likely the larger part.
- **Fallback.** If LangGraph proves impractical, write the agent loop in C# and use compiled `core` for prompts, messages and parsers.

## Working rules

- One fix per branch, with a test that fails without it; full test suite before a pull request.
- Larger design changes stay on the fork until proven.
- `build/Dockerfile` pins a compiler commit that is known to work; move it only after the examples pass.
