# Findings log

Historical record, oldest first. The current plan is in [PLAN.md](../PLAN.md); earlier plans and open questions below are superseded.

Date: 2026-12-02. Decision so far: **compile** (not a sidecar or a rewrite).

Versions: [TsClr](https://github.com/davidwhitney/TsClr) `b9cc2d5`, [SharpTS](https://github.com/nickna/SharpTS) 1.0.12, [LangChain.js](https://github.com/langchain-ai/langchainjs) `d3ab8fc` (`@langchain/core` 1.5.1). All experiments ran in Docker (Linux, .NET 10); see `spike/`.

## Result

**Neither compiler can build `@langchain/core` today.** SharpTS looks like the better base, but it has its own gaps.

## Language probes

| Probe | TsClr | SharpTS |
|---|---|---|
| Classes, private field, generics, `extends Error` | pass | **compile error** on `extends Error` ("Superclass must be a class") |
| Async ordering | **wrong**: each async call runs to completion before the caller continues | **wrong**: top-level caller line prints last |
| `await` longer than 30 s | **wrong**: returns `undefined`, exit 0 | not tested: type checker rejected `setTimeout` with a `() => void` callback |
| Generator `finally` on `break` | **wrong**: never runs | **wrong**: never runs |
| Async generator with `for await` (simple case) | pass | pass |
| Custom `Symbol.asyncIterator` | **fail** | pass |
| `AsyncLocalStorage` | **fail** | pass (one simple case) |
| Streams, `structuredClone`, `crypto.randomUUID`, `\p{L}` | pass | **fail** on `crypto` (null) |
| Same file names in two folders | pass inside a dependency | pass |

Passing probes are small. They do not show that a feature is complete.

## Real packages

| Package | TsClr | SharpTS (first error only) |
|---|---|---|
| `mustache` | **works** | parse error |
| `p-queue@6` | runtime error, "is not a constructor" | compiles; cannot load `eventemitter3` |
| `@cfworker/json-schema` | .NET rejects a regex at init | type errors on its JavaScript |
| `zod` 4.6.7 | invalid IL: missing `BREAK_TARGET` label | "Unterminated regex literal" |
| `@langchain/core/messages` | subpath not followed (2 files collected) | parse error inside `zod` |

## `@langchain/core` source

- **TsClr:** 221 of 241 files produce IL on their own. The 20 failures include `export default` / `export =` assignments (15) and namespace declarations. Assembling the 221 into one DLL then fails with "Duplicate method declaration". More errors may sit behind these.
- **SharpTS:** stops at a parse error in `utils/namespace.ts:118`.

## Other TsClr findings

- A relative import in your own project fails to build (`Reference to undefined class './other'`). The CLI compiles only the entry file. Relative imports did work inside a dependency.
- test262 quick sample: 34 passed, 5 failed, 11 skipped (87.2%).
- Its unit tests (`vitest`) did not finish within the time limit, so their state is unknown.
- From source reading, not tested: generators block a thread-pool thread each; runtime state is `[ThreadStatic]` or static; no typed C# API is generated.

## Choosing the compiler

| | TsClr | SharpTS |
|---|---|---|
| License | none detected by GitHub (`package.json` says ISC) | MIT |
| Last push | 2026-05-01 | 2026-12-01 |
| Stars | 2 | 169 |
| Written in | TypeScript, emits IL text | C#, emits IL directly |

**Recommendation: switch to SharpTS.** It is licensed, active, written in C#, and passed the async iteration and context probes that TsClr failed. Both need work on async semantics. SharpTS currently fails earlier on real packages, so this is a judgement about the base to invest in, not about what runs today.

## Plan

Effort figures are rough guesses for one developer who knows compilers and .NET.

### Step 1: size the gap (1 to 2 weeks)

1. Reduce each SharpTS failure above to a minimal repro and report it upstream.
2. Patch or stub locally to get past each first error, and count what lies behind it.
3. Ask the maintainer whether LangChain.js is a target they would accept work for.

**Gate:** continue if the error count falls steadily and fixes are accepted upstream, or a fork is acceptable.

### Step 2: compiler fixes (3 to 6 months)

1. Parser and type checker: compile the dependencies' published JavaScript and `core`'s TypeScript without errors. The checker should not block valid JavaScript.
2. Event loop ordering: callers continue at the first `await`.
3. Generator cleanup on early exit, `extends Error`, Web Crypto.
4. Module resolution for transitive packages.

### Step 3: `@langchain/core` (2 to 4 months)

Dependencies from the leaves up (`mustache`, `eventemitter3`, `p-queue`, `@cfworker/json-schema`, `zod`), then `messages`, `prompts`, `output_parsers`, `runnables`, `language_models`, `tools`. Measure by LangChain's own unit tests. Leave `langsmith` tracing out at first if it separates cleanly.

### Step 4: .NET library surface (1 to 3 months)

C# facade with `Task<T>`, `IAsyncEnumerable<T>` and `CancellationToken`; a `Microsoft.Extensions.AI` `IChatClient` adapter so provider SDKs need not be compiled; NuGet packaging and pinned upstream versions.

### Later

`langchain` agents depend on LangGraph.js, which has not been examined.

## First milestone

A C# console app that streams tokens from a fake chat model through a `RunnableSequence` as `IAsyncEnumerable<string>`.

## Progress since Phase 0 (2026-12-02)

Decision: **stay with TsClr** and fix it. This supersedes the recommendation above.

- TsClr has async support, but `await` runs synchronously. Its own `specs/09-async-concurrency.md` describes state machines, which are not implemented.
- Idea under test: rewrite async and generator functions into state machines with Babel before TsClr compiles them. With fixes #1 to #6 combined, **all probes in `spike/probes-async`, `probes-done` and `probes-agen` match Node**. These are small cases; LangChain has not been recompiled yet.
- Confirmed bug: computed calls (`obj[key]()`) lose `this`. Fix submitted as PR [davidwhitney/TsClr#1](https://github.com/davidwhitney/TsClr/pull/1); full suite shows no regression.
- Confirmed bug: a named function expression cannot see its own name. Fix verified by its test and `spike/probes-nfe/n.js`, submitted as PR [davidwhitney/TsClr#2](https://github.com/davidwhitney/TsClr/pull/2); full suite shows no regression.
- Confirmed bug: `fn.apply(this, arguments)` passed no arguments (`spike/probes-args/a.js`). PR [davidwhitney/TsClr#3](https://github.com/davidwhitney/TsClr/pull/3); full suite 759/759.
- Confirmed bug: a parameter or local sharing a function name gave invalid IL or wrong values. PR [davidwhitney/TsClr#4](https://github.com/davidwhitney/TsClr/pull/4); full suite shows no regression.
- Confirmed bug: `for...of` did not close the iterator on early exit. PR [davidwhitney/TsClr#5](https://github.com/davidwhitney/TsClr/pull/5); no suite regression.
- Confirmed bug: writes from two or more function levels down were lost. PR [davidwhitney/TsClr#6](https://github.com/davidwhitney/TsClr/pull/6); suite 759/759.
- Confirmed bug: an exported overloaded function failed with "Duplicate method declaration". PR [davidwhitney/TsClr#7](https://github.com/davidwhitney/TsClr/pull/7).
- Confirmed bug: a `break` nested inside a `switch` clause gave invalid IL or left the enclosing loop. PR [davidwhitney/TsClr#8](https://github.com/davidwhitney/TsClr/pull/8).
- The Babel pass is now a compiler option, `--lower-async` ([bielu/TsClr feature/lower-async](https://github.com/bielu/TsClr/tree/feature/lower-async), not submitted upstream). With it all 16 async probes match Node, including a 32 s await.
- Verification (`spike/verify-prs.sh`, `spike/verify-fail.sh`, from the published branches): each of the 8 new tests fails on `main` and passes on its branch; each branch passes the full suite (759/759); all 8 merged pass 766/766; unfixed `main` passes 758/758. The merge does not include `--lower-async`.
- `@langchain/core` with `--lower-async` (fixes #1 to #6 only): does not build yet. Babel failed to rewrite 32 files; 20 of 241 files do not lower (`export =`/`export default` expressions 15, namespaces 2, other 3); the other 221 assemble with duplicate method errors (#7 addresses one cause) and a missing `BREAK_TARGET` label (#8 addresses it). Not rerun since #7 and #8.
- Next: fix the Babel rewrite failures, then rerun `@langchain/core`.

### 2026-12-03: `@langchain/core` builds

- With `--lower-async` and all fixes on the combined branch ([bielu/TsClr feature/lower-async](https://github.com/bielu/TsClr/tree/feature/lower-async)), all 241 source files of `@langchain/core` compile and `ilasm` builds the DLL with no errors (`spike/run-core.sh`).
- **Not yet shown:** that the DLL loads or behaves correctly. Dependencies (`zod`, `p-queue` and others) are not included. Module initialisation order and how relative imports and `export * from` are resolved are unchecked.
- New fixes: [#9](https://github.com/davidwhitney/TsClr/pull/9) `Symbol.iterator` on built-ins; `export default <expression>` and ambient `declare` statements (fork branches, suites pending).
- Docker memory raised to 8 GB.
- Baseline suite on `b9cc2d5`: 757 of 758 pass, with intermittent failures. It finishes when run alone in a container.
- Running several test containers at once exhausted Docker's memory; run one at a time.

## Open questions

1. Switch to SharpTS, or stay with TsClr?
2. Which LangChain features are required first?
3. Upstream contributions, or a private fork?
- **Later the same day:** `HumanMessage` runs on .NET, as a console [example](../examples/human-message/) and called from C# in an Aspire solution under `src/`. This needed two more fixes: extending an imported class, and initialising a derived class's fields after `super()`.
- PRs [#10](https://github.com/davidwhitney/TsClr/pull/10) (`export default <expression>`) and [#11](https://github.com/davidwhitney/TsClr/pull/11) (ambient declarations) are open. The two newest fixes are on fork branches, suites pending.

### Next target: `PromptTemplate` (does not work yet)

- `spike/app-prompt-template` pulls in 136 modules and the npm packages `zod`, `p-queue`, `mustache`, `langsmith` and `@cfworker/json-schema`, which are not compiled.
- Fixed on the way: `import * as ns` from a compiled module, built-in parent classes, and module initialisation order (a `keepModuleOrder` option on the fork). All 136 modules now initialise.
- **Blocker:** TsClr builds a parent class as a separate object and copies its properties onto the child. A parent constructor therefore cannot call methods the subclass overrides, and its `this` is not the instance (`spike/probes-super/s.ts`). `BasePromptTemplate` does the former, and so fails. This needs construction in TsClr to be reworked.
- [#12](https://github.com/davidwhitney/TsClr/pull/12) (field order) is open.
