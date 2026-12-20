# Provider packages

An experiment: `@langchain/openai`, `@langchain/anthropic` and `@langchain/mcp-adapters` compiled with TsClr, each as a DLL of its own that uses the compiled LangChain in `LangChain.Core.Compiled.dll`. The product does not use them.

## Result

All three compile and load, and answer as in Node against a server that stands in for the services: a whole answer, a streamed one, tool calls, an agent with a tool, a streamed agent and an error. Each was run ten times with and ten times without native code.

Their own unit tests, see [conformance](../../docs/conformance.md):

| Package | Version | Pass in Node | Also compiled |
|---|---|---|---|
| `@langchain/openai` | 1.8.6 (`openai` 7.48.0) | 472 | 472 |
| `@langchain/anthropic` | 1.6.7 (`@anthropic-ai/sdk` 1.7.0) | 374 | 374 |
| `@langchain/mcp-adapters` | 2.0.3 (`@modelcontextprotocol/client` 2.4.0) | 476 | 469 |

Six of the seven MCP tests that differ come from the validator of JSON Schema. The SDK's usual one, `ajv`, writes JavaScript and runs it, which a compiled program cannot do, so the build takes the SDK's other one, `@cfworker/json-schema`. Its messages differ, a schema that is not valid is accepted, and a missing value gives an error of its own. In the seventh, a server of the older MCP SDK that runs inside the compiled program answers with an error. Its cause is not traced.

## Cost

Linux x64, 8 logical processors, one run of the build. Start-up is the median of seven, with the pin 9a60cde; the sizes with a provider in the core DLL are from the pin 94dd965.

| | Core alone | OpenAI | Anthropic | MCP |
|---|---|---|---|---|
| Modules | 797 | 320 | 331 | 88 |
| Compile | 7.0 s | 6.1 s | 5.9 s | 5.6 s |
| Whole build: graph, compile, assemble, native code | 13.1 s | 8.9 s | 8.3 s | 7.4 s |
| DLL | 9.0 MB | 2.9 MB | 2.3 MB | 1.5 MB |
| With native code | 31.0 MB | 10.2 MB | 8.0 MB | 5.6 MB |
| Start-up; for a provider, on top of the core | 0.46 s | 0.10 s | 0.13 s | 0.17 s |
| with native code | 0.15 s | 0.02 s | 0.03 s | 0.06 s |
| In the core DLL instead: its size | 9.0 MB | 11.8 MB | 11.2 MB | 10.4 MB |
| its size with native code | 31.0 MB | 41.2 MB | 39.0 MB | 36.6 MB |

All three in the core DLL: 15.5 MB (54.6 MB with native code) and 11.4 s to compile. Every program would pay that, also one that uses none of them.

Most of the compile time of a provider goes into reading the core modules again. MCP makes about 700 zod schemas when it loads. With the pin 94dd965 its start-up was 1.7 s (one run, on a busy machine); the likely reason for the difference is item 115 of [tsclr-fixes](../../docs/tsclr-fixes.md), one object for each `import * as ns`.

## Recommendation

A DLL and an optional package for each provider, as `Bielu.LangChain.Extensions.AI` is for `IChatClient`. On the C# side there are two ways in:

- `IModelClient` of `ChatModel`: the package gives an implementation that calls the compiled `ChatOpenAI`. It fits the API there is, but each answer is converted twice (JavaScript to C# and back).
- The JavaScript model given to the facade directly. That needs a kind of `ChatModel` that holds a compiled model, and keeps what `ModelReply` has no place for (usage, reasoning, citations).

A provider DLL should work only with the core DLL it was compiled against, because module names and exports are fixed when it is compiled. That follows from how the compiler names them; mixing versions was not tried. The packages must therefore be released together, with an exact version of the dependency.

## Files

| File | Purpose |
|---|---|
| `package.json`, `package-lock.json` | The providers, with the versions of LangChain that the product has |
| `compile.ts` | Compiles what a provider adds to the core |
| `in-container.sh` | Core, providers, native code, sizes, times, and the check in Node and compiled |
| `check/` | The stand-in server, what is asked of a model and of MCP, and a host in C# |

Run `in-container.sh` in the build image with the facade as its argument. `PROVIDERS="openai anthropic mcp"` says which, `TOGETHER=1` puts them in the core DLL.
