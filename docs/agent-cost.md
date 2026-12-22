# Why an answer of the agent takes longer than in Node

20 December 2026. [agent-load.md](agent-load.md) found that .NET needs about three times as long as Node for one answer of the chat agent.
`sh spike/agent-cost/run.sh` runs **the same JavaScript** in both, without HTTP and without a model client: one tool call, then 30 tokens, ten at once, after 25 s of warm-up.

| | .NET before | after items 115 to 117 | Node 24 |
| --- | --- | --- | --- |
| Per answer, on the one JavaScript thread | 7.9 ms | 7.3 ms | 1.5 ms |
| Allocated per answer | 6.7 MB | 5.6 MB | |

The difference is five times, not three: the Node service of the load test streams in another way, which costs it more.

Item 120 made it faster again, see [the second round](#second-round). The numbers up to there are from before it.

## What it is not

- **Settings.** Server or workstation GC, the size of generation 0, PGO, precompiled code, on-stack replacement: none makes it clearly faster. 97% of the samples are in fully optimised code.
- **Waiting.** The JavaScript thread is busy all the time, and the garbage collector stops it for 0.3 ms per answer.
- **Slow memory.** Both run about 1.1 instructions per clock cycle. .NET executes **38 million instructions** per answer, and Node 9 million.

## What it is

One answer makes about 27,000 calls, 47,000 reads of properties and 6,600 writes. The compiler does not know the types, so each of them is a call of a function of the
runtime that looks at what it got. Node's compiler watches the types while the program runs, and replaces most of these by a few instructions, or by none.

| Instructions of .NET | Share | Per answer |
| --- | --- | --- |
| The compiled JavaScript itself | 21% | 7.7 million |
| Finding and reading properties | 18% | 6.8 million |
| Operators and conversions | 12% | 4.3 million |
| Calls: the array of arguments, the state that is saved and put back | 12% | 4.3 million |
| Casts, GC write barriers, copying memory | 10% | 3.6 million |
| Writing, copying and listing properties | 9% | 3.4 million |
| Allocation | 5% | 2.0 million |
| Promises and async | 4% | 1.5 million |
| The rest | 10% | 3.9 million |

The groups are by the name of the method that runs, so they are approximate. There is no single slow place: the first method in the list has 6%.

C# is fast because its compiler knows every type and where each field is. Compiled JavaScript has neither, so it does not become fast by running on .NET.

## Mistakes that were found, and fixed

Together they give the difference between "before" and "now" (items 115 to 117 in [tsclr-fixes.md](tsclr-fixes.md)).

- **The object of `import * as ns` was made again at every use**, with a property for each export. That was 14% of all the memory. It also meant that `ns === ns` was false.
- **The cache for reading properties never worked for built-ins.** It compares names as objects, and `push`, `map`, `Math` and the others had equal strings that were not the same object.
- **Each step of a `for...of` loop over an array, `Map` or `Set`** called `next()` and made a result object, which no program can see.
- `chains.ts` of the facade lacked a `}`. Node refuses that file; TsClr compiled it without a word.

## Second round

Compiler bdee843, with the same compiled LangChain: only the runtime changed. Averages of four runs each, taking turns, on the machine when it was quiet (so the first column is lower than the 7.3 ms above).

| | Before | Now | |
| --- | --- | --- | --- |
| Per answer, on the one JavaScript thread | 6.7 ms | 5.8 ms | 14% less |
| Allocated per answer | 5.6 MB | 4.7 MB | 16% less |
| Instructions per answer | 33.5 million | 28.5 million | 15% less |

`run.sh` with the product of this pin gives 5.6 and 6.0 ms in two runs, and Node 1.5 ms in both: just under four times.

Through the C# library (`spike/several-threads`, medians of three runs):

| Per second | Before | Now | |
| --- | --- | --- | --- |
| Agent, one thread | 63 | 74 | 17% more |
| Agent, four threads | 141 | 167 | 19% more |
| Chain, one thread | 5,649 | 6,736 | 19% more |
| Chain, four threads | 24,731 | 29,810 | 21% more |

What gave it, measured one after the other. Differences below 0.1 ms are within what two runs differ by.

| Change | Per answer | Allocated |
| --- | --- | --- |
| Calls: look at the stack every eighth level, save only the state that changes | 0.14 ms | |
| Checks of types without a cast, truth and equality in place | 0.2 ms | |
| Typed arrays (the SHA-1 of `uuid` is JavaScript over them), listing and copying of properties | 0.05 ms | 0.1 MB |
| Event loop and promises without closures and .NET tasks | 0.3 ms | 0.4 MB |
| A plain property is its value, without a descriptor object | 0.1 ms | 0.4 MB |
| Names that are missing, iterators of arrays, numbers that cannot be NaN | 0.06 ms | |

## Third round

Two of the items that were left, in the same way: before and after each, the whole product, four rounds each, taking turns. The machine was busier than in the second round, so only the differences count.

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin bdee843 | 5.6 ms | 4.7 MB | 28.1 million |
| SHA-1 of version 5 UUIDs from .NET: `build/product/replace`, item 122 | 5.45 ms | 4.5 MB | 25.3 million |
| Array patterns through a cursor, item 123 | 5.3 ms | 4.4 MB | 23.9 million |

Together 6% less time and memory, and 15% fewer instructions. SHA-1 had been 9% of the time in the profile of the second round; the faster bitwise operators of that round had already taken part of it.

## Fourth round

Each change against the same build of LangChain with the compiler before it, five rounds each, taking turns; two copies of that build differed by up to 2%.

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin c4e6301 | 5.06 to 5.14 ms | 4.39 MB | 23.4 million |
| `Error.stackTraceLimit`, item 125 | 4.93 to 4.97 ms | 4.35 MB | 23.0 million |
| Errors without any stack, only to see the limit | 4.90 ms | 4.32 MB | 22.9 million |

Making an error had cost 3% of an answer, nearly all of it the walk over the .NET stack. LangGraph makes an `EmptyChannelError` for each read of an empty channel and sets `Error.stackTraceLimit` to 0 around it, so that Node skips the stack; TsClr had no `stackTraceLimit`. With it, those errors walk no stack. Errors made otherwise keep theirs, now at most 10 frames as in Node.

Objects with a fixed layout were tried in the fork and not kept: objects of the same names in the same order sharing one list of names, a cache of methods found on prototypes, and object literals that get their layout once. They pass the suite and conformance, but an answer took as long as before (5.05 to 5.29 ms against 5.08 to 5.15 ms) with 5% less allocated, as making and finding the shared layouts cost what the reads saved. The layouts are also kept for the life of the process, which needs limits that were not worked out.

The JavaScript thread is busy all the time and does about one instruction per cycle, with a cache miss every 35 instructions: memory more than work. A smaller first generation of the garbage collector (`DOTNET_GCgen0size`, `DOTNET_GCgen0MaxBudget`) changed nothing, and the time the collector stopped did not change either, so .NET 11 seems to ignore both.

## What would help more

Not done; each is a larger change. The shares are of the profile after the second round, and limits, not expected gains.

| | What it can save at most |
| --- | --- |
| Objects with a fixed layout: the place of a property is known after a comparison of one pointer. Now each method is looked for in the object first, then in its prototype. Tried in the fourth round: no faster | finding properties, about 15% |
| Arguments of a call without an array; the compiler has to make other code for it | about 0.9 MB of the 4.7 MB |
| Waking a .NET thread once for several tokens instead of once for each (measured before the second round, in the HTTP service) | about 6% of the time |
| Errors that collect their stack only when it is read; .NET has no setting for it. The errors LangGraph makes for control flow skip it since the fourth round | about 1.4% left, from the stream polyfill's `TypeError`s |

All of them together would still leave it slower than Node.
