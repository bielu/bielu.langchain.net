# Plan: compile the whole LangChain SDK for .NET

Updated 2026-12-03. History and evidence: [docs/findings-log.md](docs/findings-log.md).

## Goal

Compile all of the LangChain.js SDK with [TsClr](https://github.com/davidwhitney/TsClr) and offer it as a .NET library, with enough working to build a full agent in the example project.

## Where we are

| Works | Evidence |
|---|---|
| `HumanMessage`, called from C# through Aspire | `src/`, `examples/human-message/` |
| `PromptTemplate` formatting (fork branch `poc/shared-construction` only; not yet in the pinned build) | `spike/app-prompt-template/` |
| `@langchain/core` source assembles into a DLL (241 files). Assembling is not running | `spike/run-core.sh` |

Not working or never tried: npm dependencies, chains (`invoke`, `pipe`, streaming), async calls from C#, model calls over the network, tools, `langchain` agents, LangGraph.

## Scope

Assumed: the `langchain` package and everything it installs. Versions from a clean install on 2026-12-03:

| Package | JavaScript files | State |
|---|---|---|
| `@langchain/core` 1.5.1 | 324 | source assembles; mostly never run |
| `langsmith` 0.14.3 | 294 | not tried |
| `zod` 4.6.7 | 124 | failed (`BREAK_TARGET`, since fixed); not retried |
| `@langchain/langgraph-sdk` 1.17.0 | 115 | not tried |
| `@langchain/langgraph` 1.7.7 | 92 | not tried |
| `langchain` 1.6.9 | 76 | not tried |
| `@cfworker/json-schema` 4.1.7 | 18 | failed on a regular expression; not retried |
| `@langchain/langgraph-checkpoint` 1.2.3 | 15 | not tried |
| `js-tiktoken`, `p-queue`, `eventemitter3`, `mustache`, `base64-js`, and 5 others | about 28 | `mustache` worked; `p-queue` failed |

About 1,090 files in total; `@langchain/core` is under a third.

**Not in scope unless asked:** the 30-odd provider packages (`libs/providers`), `langchain-classic`, text splitters and MCP adapters. Models come from .NET through `Microsoft.Extensions.AI` `IChatClient`.

## Definition of done

Each package passes three levels, and is only "done" at the third:

1. **Builds:** every file compiles and the DLL assembles.
2. **Loads:** all modules initialise.
3. **Behaves:** selected programs, and then the package's own unit tests, give the same results as Node.

## Milestones

| # | Milestone | Done when |
|---|---|---|
| 1 | **Whole-SDK build report.** One command compiles every package in scope and lists failures by cause | the report is in the repo and rerunnable |
| 2 | **npm package resolution.** The build follows `import "zod"` and package `exports` maps, into one or several assemblies | the dependency graph of `langchain` is collected with nothing skipped |
| 3 | **Everything builds** | level 1 for all packages |
| 4 | **Everything loads** | level 2 for all packages |
| 5 | **Async from C#.** The wrapper runs the JavaScript event loop and returns `Task` | an async LangChain call is awaited from the API service |
| 6 | **Chains** | `prompt → fake model → output parser` matches Node, including streaming |
| 7 | **Real model** through `IChatClient` | a real response reaches C# |
| 8 | **Tools** defined as C# delegates | a model calls one |
| 9 | **Agent** with `createAgent` and LangGraph | an agent completes a tool loop in the example project |
| 10 | **Conformance** | LangChain's unit tests run, with a tracked pass rate |

Milestones 1 to 4 widen what compiles. Milestones 5 to 8 can proceed on `core` alongside them.

## Known risks

- **Compiler maturity.** Every new area has exposed several TsClr bugs, some giving wrong values with no error. Loading is no proof of correct behaviour, hence level 3.
- **`AsyncLocalStorage`** is missing, and LangGraph is expected to need it (not yet checked).
- **Upstream.** 15 pull requests to TsClr are open with no response, so the work may stay on the fork.
- **Licence.** TsClr has no licence file. Settle this with its author before distributing binaries or publishing a package.
- **Effort.** Months, not days; milestone 1 will give the first grounded estimate.
- **Fallback.** If LangGraph proves impractical, write the agent loop in C# and use compiled `core` for prompts, messages and parsers.

## Working rules

- One fix per branch, with a test that fails without it; full test suite before a pull request.
- Larger design changes stay on the fork until proven.
- `build/Dockerfile` pins a compiler commit that is known to work; move it only after the examples pass.
