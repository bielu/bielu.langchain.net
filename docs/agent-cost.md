# Why an answer of the agent takes longer than in Node

20 December 2026. [agent-load.md](agent-load.md) found that .NET needs about three times as long as Node for one answer of the chat agent.
`sh spike/agent-cost/run.sh` runs **the same JavaScript** in both, without HTTP and without a model client: one tool call, then 30 tokens, ten at once, after 25 s of warm-up.

| | .NET before | after items 115 to 117 | Node 24 |
| --- | --- | --- | --- |
| Per answer, on the one JavaScript thread | 7.9 ms | 7.3 ms | 1.5 ms |
| Allocated per answer | 6.7 MB | 5.6 MB | |

**27 December 2026: .NET is level with Node**, with LangChain patched in .NET and as published in Node, see [the comparison](#level-with-node).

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

## Fifth round

22 December 2026, after the fourth round was merged. `sh spike/agent-cost/run.sh` three times with pin 3136913: **5.03 to 5.13 ms per answer, against 1.36 to 1.39 ms in Node**, about 3.7 times. When this file began it was 7.9 against 1.5 ms.

Four more changes were tried in the fork and not kept: none made an answer measurably faster. Each was measured as in the fourth round, ten rounds each against two identical copies of the build before it, which differed by up to 1%.

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin 3136913, two copies | 4.89 to 4.98 ms | 4.35 MB | 23.1 to 23.4 million |
| `{ ...a }` into an empty object copies all of `a` at once | 4.92 ms | 4.32 MB | |
| No thread-static for the state of a call, only to see the limit (not correct with several threads) | 4.89 ms | 4.35 MB | |
| Calls without an array of arguments: a function that never needs the array gets a method that takes its parameters one by one | 4.98 ms | 4.05 MB | 23.2 million |
| The same, with a path for calls with exactly as many arguments as parameters | 4.99 ms | 4.05 MB | 22.8 million |

The calls without an array took 7% less memory, but made the compiled DLL 13% larger and an answer no faster: making a small array costs a few dozen instructions, and they were about a third of the arrays (async functions, built-ins and calls with an array still make theirs). Counting all of them would not reach 3%.

A profile of clock cycles agrees with the profile of instructions above: no method takes a clearly larger share of the time than of the instructions, so there is no single place where the thread waits for memory. The time goes where the instructions are. In the second round 15% fewer instructions gave 14% less time; only a change that removes many of them, such as a compiler that specialises code to the types it sees or inlines small functions, would close more of the gap. That is a project of weeks with an uncertain result.

Item 126, from the same search: a function no longer saves, sets and restores the function that runs at every call, only one whose
`arguments` object has a `callee` or that is a generator function. Against two identical copies of the build before it, twice, ten rounds each:

| | Per answer | Instructions |
| --- | --- | --- |
| Pin 3136913, two copies | 4.93 to 4.95 ms | 23.3 to 23.4 million |
| Item 126 | 4.86 to 4.90 ms | 22.6 to 22.8 million |

Measured and not kept, each against two copies of the build before it, ten rounds each:

| | Per answer | Baselines | |
| --- | --- | --- | --- |
| The stack check at every eighth call left out altogether, only to see the limit | 4.89 ms | 4.87, 4.92 ms | between the baselines |
| Room in a new instance of a class for as many properties as the last one of its class got | 4.92 ms | 4.89, 4.94 ms | between the baselines, more memory |
| No thread-static for the call, the event loop and the async context, only to see the limit | 4.90 ms | 4.92, 4.95 ms | below both, by under 1% |

Three more changes, each below both baselines by under 1% alone (one object for each reaction of a promise, the bits of the names an object has had looked at first, a plain queue for the microtasks of the loop's own thread), were measured together and became item 127. Where a variant ran in the middle position it tended to come out a little ahead of the baselines on either side of it, so a lead of under 1% from one run is not taken as a gain; item 127 was measured again with two copies of it and two of the baseline, alternating.

Item 127 (pin 132f676) puts those three together: one object for each reaction of a promise, the names an object has had looked at first, and a plain queue for the microtasks of the loop's own thread. Twenty rounds, two copies of each build, alternating:

| | Per answer | Allocated per answer | Instructions per answer |
| --- | --- | --- | --- |
| Item 126 (pin 5badc0a), two copies | 4.935, 5.015 ms | 4,376 KB | 22.5M, 22.6M |
| Item 127, two copies | 4.93, 4.915 ms | 4,235 KB | 22.2M, 22.3M |

Both copies are below both baselines, but by only 0.005 ms against the nearer one: the gain that is sure is 3% less allocation and 1% fewer instructions, not time. It was kept under the rule of that round (both copies below both baselines); under the stricter rule set after round 16 (below both by at least 0.5%) it would not count as faster.

Item 128 (pin 3529c84): a cached read of a property that neither the object nor any of its prototypes has, all of them ordinary objects, gives `undefined` at once; before, the read as usual looked through all of them a second time. Counted over the benchmark, about one cached lookup in seven ended that way. Twenty rounds, two copies of each build, alternating:

| | Per answer |
| --- | --- |
| Item 127 (pin 132f676), two copies | 4.90, 4.87 ms |
| Item 128, two copies | 4.84, 4.81 ms |

Item 129 (pin 957b963): a method of an ordinary object that, by the bits of the names it has had, surely has no property of that name is looked for on its prototype at once. Twenty rounds, two copies of each build, alternating:

| | Per answer |
| --- | --- |
| Item 128 (pin 3529c84), two copies | 4.885, 4.89 ms |
| Item 129, two copies | 4.845, 4.82 ms |

Item 130 (pin 0f3dbd6): the .NET regex of a pattern and its flags is made once instead of at each evaluation of a regex literal. Twenty rounds, two copies of each build, alternating:

| | Per answer |
| --- | --- |
| Item 129 (pin 957b963), two copies | 4.83, 4.81 ms |
| Item 130, two copies | 4.745, 4.735 ms |

After item 130, measured and not kept, twenty rounds with two copies of each build, alternating. From the third of these on (Map, Set and the like), a change has to be below both baselines by at least 0.5% to count; that bar was set after that round's result, which was below both by 0.2%:

| | Per answer | Baselines (item 130) |
| --- | --- | --- |
| A RegExp made without its own test, exec, source, flags and the like (they are on the prototype), and with one lastIndex getter and setter for all | 4.755, 4.755 ms | 4.785, 4.74 ms |
| The compiled LangChain run by the JIT alone, without the precompiled (ReadyToRun) code | 4.745, 4.75 ms | 4.74, 4.75 ms |
| Map, Set, Promise and generator objects read as ordinary objects by the inline cache, so that their methods are looked for on the prototype at once | 4.75, 4.745 ms | 4.76, 4.775 ms |
| `Realm.Current` inlined (its throw in a method of its own) | 4.735, 4.765 ms | 4.78, 4.76 ms |
| The lighter RegExp, Map, Set and the like read as ordinary, and `Realm.Current` inlined, together | 4.74, 4.76 ms | 4.80, 4.76 ms |

The precompiled code only shortens the start: after the warm-up the JIT has replaced what is hot. The lighter RegExp is closer to Node (`Object.keys(/a/)` is empty there), but not faster.

Also measured and not kept: a cache of the place of a property written at each site, as there is for reads (4.825 and 4.815 ms against 4.835 and 4.81 ms). And `x === "literal"`, `x === null` and `x === undefined` compiled as a test of the one value instead of the general comparison (4.87 ms against 4.88 and 4.88 ms).

Item 131 (pin bd69691) puts right what item 128 broke: a getter on the global object that gives `undefined` ran twice, since `GetGlobal` read the global again to tell it from one that is not there. It now only asks whether the global object has the name.

### ReadableStream of our own

The runtime's streams are stubs, so the prelude brought in `web-streams-polyfill`, compiled with the rest. Its `ReadableStream` took about 9% of an answer: many small functions, checks of every argument and brand, and a TypeError for every reader whose lock is released. `build/report/streams/readable-stream.mjs` is a `ReadableStream` of the standard's default streams with the steps of its algorithms in the same order, and the prelude uses it in place of the polyfill's. Byte streams are still the polyfill's; `pipeTo`, `pipeThrough` and `tee` use only the public reader and writer, so the polyfill's `TransformStream` and `WritableStream` work with it, and `instanceof ReadableStream` is true of the polyfill's streams too (`event_source_parse` asks). `node build/report/streams/check.mjs` runs ten scenarios (pulls between other promise ticks, start and close, errors, a released lock, cancel, async iteration and break, pipeThrough and pipeTo, tee, from and sizes, a subclass) on Node's own ReadableStream and on ours: what they print is the same, in the same order.

Twenty rounds, two copies of each, alternating, at the same pin (bd69691):

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| The polyfill's ReadableStream | 4.67, 4.715 ms | 4,201 KB | 22.4M |
| Ours | 4.595, 4.61 ms | 4,112 KB | 21.2M |

About 2% less time. A first version without the new promise the standard has around what a source returns, and with the order of steps simplified, was 4% faster, but it was not the standard: pulls came a tick early.

Conformance is unchanged (core 1,496 of 1,496, langgraph 1,681, checkpoint 148, openai 472, anthropic 374, mcp 469 of 476).

### Measured and not kept, at pin bd69691

| | Per answer | Baselines |
| --- | --- | --- |
| Every property lookup done twice (a probe of what lookups cost) | 4.82, 4.85 ms | 4.635, 4.62 ms |
| Data properties with a descriptor (those of the built-ins and of the global object) and methods of arrays read on the fast path: 7 million fewer slow reads in a run, 3% fewer instructions | 4.61, 4.57 ms | 4.585, 4.595 ms |
| That, and an array of the thread for the arguments of a compiled function that reads them only in its prologue (438 KB less per answer) | 4.665, 4.66 ms | 4.61, 4.58 ms |

(Promise following without resolving functions, measured here with the polyfill and no gain, was kept later: see the next section.)

Doubling the lookups costs 4.5%, so lookups themselves are a small part; that probe does not see the cache misses of the first lookup. 2.9 MB more garbage per answer (a probe) costs about 10%, yet allocating less in these two ways saved nothing, or was slower: the array of the thread is a thread-static, whose reads on Linux are not free, and the comment in `JSFunction.Call` says such arrays were tried before. Per answer the compiled agent runs 22.3 million instructions, has 232,000 branch misses and allocates 4.2 MB; Node runs 9.2 million, has 55,000 and allocates about 1.3 MB (from its GC trace).

### A promise resolved with another follows it with one reaction (item 132)

With our ReadableStream every pull resolves a promise with another, and following one took two native functions and a promise of `then()` that nobody sees. Item 132 follows it with one reaction, in the same ticks. Twenty rounds, two copies of each, alternating, against the build with our ReadableStream at pin bd69691:

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin bd69691 | 4.60, 4.585 ms | 4,112 KB | 21.2M |
| Pin 431bdea (item 132) | 4.55, 4.525 ms | 3,954 KB | 20.8M |

Measured before our ReadableStream, with the polyfill's, it saved nothing (4.63 and 4.65 ms against 4.64 and 4.67 ms).

### Measured and not kept, at pin 431bdea

Each against two copies of the build at pin 431bdea with our ReadableStream, alternating; 20 rounds unless it says otherwise.

| | Per answer | Baselines | Why it saves nothing |
| --- | --- | --- | --- |
| One more object between an object and its property map (a probe of what removing one costs) | 4.645, 4.62 ms | 4.535, 4.515 ms | 2.4% slower: removing that step could save at most that much |
| The property map a struct in the object, its count, name bits and index in a first entry of its array: one step and one object fewer, objects no larger | 4.60, 4.705 ms | 4.57, 4.495 ms | 8% more instructions: every loop over the properties reads the count from the array |
| A spread into an empty object copies the entries and the index of a map of plain values whole | 4.74, 4.76 ms | 4.78, 4.755 ms | 27 KB less per answer, no less time |
| Set, Map, Date and the errors made without reflection; no closure made on every Resolve of an object and on every read of a property of a string or number; `arguments` without descriptors and with names made once | 4.345, 4.385 ms | 4.375, 4.415 ms | 144 KB less per answer and 1.5% fewer instructions, under the bar of 0.5% |
| A call site keeps the method it found on the prototype, without checks (a probe; 3 rounds) | 4.56 to 4.62 ms | 4.31 to 4.48 ms | slower: a static that holds a reference is reached through one more step, and the lookup on the prototype costs little |
| `DOTNET_GCWriteBarrier=1` | 4.355, 4.37 ms | 4.36, 4.345 ms | the same |
| `DOTNET_TieredCompilation=0`; `DOTNET_TieredPGO=0` (3 rounds) | 6.1; 5.0 ms | 4.6 to 4.8 ms | 28% and 5% slower: leave both on |
| Calls counted to 200 before tier 1, on-stack replacement later, three guesses of the type for a virtual call, larger limits of inlining (3 rounds each) | 4.35 to 4.91 ms | 4.54 to 4.60 ms | within the noise |

Where the allocations come from, from a trace of the runtime's allocation ticks with their stacks (`dotnet-trace`, `Microsoft-Windows-DotNETRuntime:0x1:5`): arrays of values 26%, arrays of property entries 15% (a fifth of those from the spreads of `CallbackManager.addMetadata`), arrays 6%, functions 5%, property maps 4.5%, objects 4%, promises 4%. The misses of the first-level data cache fall for 14% in the lookups of methods (`GetMethod`, `Find`, `TryGetOther`, `GetByStringKey`, `FindIndexed`) and for about 10% in the runtime's native allocation code.

### The arguments object of a strict function (item 133)

eventemitter3's `emit` reads `arguments.length` and `arguments[i]` on every event, and every call made a whole object for them. Item 133 keeps the array until something treats the object as another. Twenty rounds, two copies of each, alternating:

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin 431bdea | 4.35, 4.35 ms | 3,954 KB | 21.0M |
| Pin a1e6905 (item 133) | 4.30, 4.30 ms | 3,880 KB | 20.5M |

### Fewer allocations, and strings first in strict equality (item 134)

Two changes, each below the 0.5% bar alone (the allocation clean-up below, and a string-first check in `===`), measured together. Twenty rounds, two copies of each, alternating:

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin a1e6905 | 4.28, 4.265 ms | 3,879 KB | 20.7M |
| Pin 73a2a51 (item 134) | 4.24, 4.24 ms | 3,747 KB | 20.4M |

Measured and not kept at pin a1e6905: calling f at once in `f.call(thisArg, ...)` when the method is `Function.prototype.call` (a compiler change): 4.265, 4.265 ms against 4.285, 4.27 ms, 11 KB less.

### One delegate per compiled function, and f.call at once (item 135)

Two compiler changes, each below the 0.5% bar alone, measured together. Twenty rounds, two copies of each, alternating:

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin 73a2a51 | 4.24, 4.24 ms | 3,747 KB | 20.4M |
| Pin d4d367f (item 135) | 4.185, 4.21 ms | 3,639 KB | 20.2M |

Measured again on 2026-12-24 with the runtime built the same way for both (JIT only): 4.235, 4.23 ms against 4.27, 4.24 ms for pin 73a2a51, 108 KB less. That is 0.2–0.9% faster, so the second copy is below the 0.5% bar. The table above compared a precompiled runtime with a JIT-only one and overstates the gain.

Alone, the shared delegate gave 4.25, 4.26 ms against 4.27, 4.29 ms (98 KB less), and `f.call` 4.265, 4.265 ms against 4.285, 4.27 ms.

Measured and not kept at pin 73a2a51:

- Sizing the property table of a spread once (`{ ...a, ...b }` grew it again for `b`): 20 KB less, no change in time in a short run.
- Reusing the cursor of an array pattern after its close: 90 KB less, but slower in a short run (4.37, 4.25 ms against 4.19, 4.18 ms), probably because a long-lived object then holds young references; pooling objects does not pay here.

### Measured and not kept, at pin d4d367f

Twenty rounds, two copies of each, against two copies of pin d4d367f whose runtime was built the same way:

| Change | Variant | Baseline | Allocated |
| --- | --- | --- | --- |
| `Array.prototype` as a class of its own that holds its iterator, so the check that an array iterates as usual reads no thread-local realm | 4.225, 4.23 ms | 4.22, 4.22 ms | same |
| Array elements in the array itself (an array and a count instead of a `List`) | 4.205, 4.225 ms | 4.23, 4.24 ms | 72 KB less |
| The same with the property table of a spread sized once | 4.20, 4.19 ms | 4.19, 4.225 ms | 91 KB less |
| Calling compiled functions through the entry of their method (`ldftn`, then a function pointer) instead of their delegate, whose thunk takes about 0.6% | 4.22, 4.205 ms | 4.235, 4.23 ms | 20 KB more |

Cuts of about 100 KB of allocation no longer show in the time.

A first build of the function-pointer call overflowed its stack. That was an error in the change (the fallback for built-ins called itself), not in the pointer call.

One more, not measured over 20 rounds:

- LangChain without its precompiled (ReadyToRun) code, the JIT only: 4.12, 4.18 ms against 4.10, 4.10 ms in a short run. Precompiling costs nothing once the code is hot.

### Ceiling test: the compiled code or the object model?

`CallbackManager.copy` and `addMetadata` of `@langchain/core` take 0.341 ms per answer compiled against 0.077 ms in Node (CPU profiles of both). As a test only, both were written by hand in C# over the same runtime objects and put on `CallbackManager.prototype` in place of the compiled ones (about 35 and 55 calls per answer). The question was whether the compiled code or the runtime objects underneath are what is slow.

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Hand-written in C# | 4.15, 4.165 ms | 3,398 KB | 19.3M |
| Compiled, pin d4d367f | 4.21, 4.21 ms | 3,639 KB | 20.2M |

That saves about 0.05 ms, though it cut instructions by 4.5% and allocation by 6.6%. Hand-written code over the same general runtime calls (getting and setting a property by name, listing keys, making objects and arrays) is hardly faster than the compiled code, which has inline caches. That says little about code specialised to types, which would read slots directly; that was not tested. It does fit what other changes showed: fewer instructions no longer save time in proportion, so stalls (cache misses, mispredicted branches) are probably most of it.

### Where the cycles go, and less code (item 136)

Top-down counters of the JavaScript thread (`perf stat -M PipelineL1,PipelineL2`, Ryzen 9 7950X), at pin d4d367f and in Node on the same machine:

| | .NET | Node |
| --- | --- | --- |
| Waiting for instructions (frontend bound) | 65% | 59% |
| Waiting for data (backend bound, memory) | 9% | 12% |
| Mispredicted branches | 6% | 6% |
| Doing work (retiring) | 18% | 21% |
| Instructions per answer | 20.3M | about 9.2M |
| Misses of the instruction cache per answer | about 1.41M | about 0.64M |

Both miss the instruction cache about once every 14 instructions, so the time follows how much code an answer runs through, not the number of instructions in code that is already in the cache. That is why cutting instructions in hot code (fewer arguments arrays, the descriptor read path, the hand-written `copy`) saved little. The JIT made 3.46 MB of optimised code for 1,115 methods of the compiled LangChain, about 8 bytes for each byte of IL; the body of LangGraph's `_streamIterator` alone is 49 KB.

Item 136 makes the three helpers of a property read calls instead of inlining them into every read: 2.75 MB of optimised code (20% less), the same instructions. Twenty rounds, two copies of each, alternating:

| | Per answer | Allocated | Instructions |
| --- | --- | --- | --- |
| Pin d4d367f | 4.18, 4.21 ms | 3,639 KB | 20.2M |
| Pin fbc4a23 (item 136) | 4.10, 4.08 ms | 3,639 KB | 20.3M |

### Measured and not kept, at pin fbc4a23

After item 136 five more changes tried to make the code smaller or the method lookup shorter. Medians of two copies of each, alternating with two copies of pin fbc4a23; 20 rounds, the last one 10:

| Change | Variant | Baseline | |
| --- | --- | --- | --- |
| Calls of a function value (`CallFunc0` to `CallFunc6`) not inlined | 4.16, 4.12 ms | 4.165, 4.17 ms | one copy under the 0.5% bar |
| Truth and strict equality not inlined | 4.18, 4.215 ms | 4.165, 4.17 ms | slower |
| The throw of the check for `let` before its value in a method of its own | 4.125, 4.13 ms | 4.13, 4.13 ms | total code unchanged |
| Making a property of an object literal (`CreateDataProperty`) not inlined | 4.10, 4.13 ms | 4.16, 4.14 ms | 8.5% less code, one copy under the bar |
| The same, and making the object itself (`CreateObject`) | 4.105, 4.13 ms | 4.16, 4.14 ms | the same |
| Each call site keeps the prototype and the method it found last, without the checks a correct version needs | 4.385, 4.31 ms | 4.33, 4.305 ms | no gain even so; the second design tried, do not try a third |

### Where the misses are, and what separates .NET from Node

Counters of the JavaScript thread at pin fbc4a23 and of Node, on the same machine, 3 s windows after the warm-up:

| | .NET | Node |
| --- | --- | --- |
| Instructions per clock cycle | 1.05 | 1.29 |
| Instruction lines fetched from the L2 cache, per 1,000 instructions | 39 | 36 |
| Instruction lines fetched from beyond the L2 cache, per 1,000 instructions | 19 | 23 |
| Clock of the core while the thread runs (user and kernel) | 4.80 GHz | 5.28 GHz |
| Share of the cycles in the kernel | 3.5% | 1.0% |
| Time the thread is on a core | 97% | 100% |
| Instructions per answer | about 20.3M | about 9.2M |

- **Code placement does not separate the two.** For the same number of instructions both fetch about as many lines, Node even more of them from far away. Keeping the thread on one core changes nothing (19.5 instead of 18.7 per 1,000).
- **Most of the gap is the number of instructions**, 2.2 times as many. The rest is 1.2 times fewer of them per cycle, a clock that is 1.1 times slower, and about 5% in the kernel or off the core. Together that is about 3.1 times, close to the 3.2 measured. The clock, the kernel and the time on a core were measured one after the other on the same cores.
- **The compiled JavaScript is the smaller part of the misses**: 22% (at pin d4d367f), against 42% in the TsClr runtime, 9% in .NET's own library and about 11% in native code. That is why shrinking the call sites gives little after item 136.
- **The misses of the runtime are spread out**: the first 5 methods have 13% of all misses, the first 20 have 22%, and the first 80 have 34%. No single method is worth a project.

### Threads that wait must not spin

.NET's thread pool lets a thread without work spin for a while before it sleeps. Each piece of an answer wakes such threads, so several of them spin next to the one thread that runs JavaScript. They share its core and lower its clock. One setting of the application stops it:

```xml
<ItemGroup>
  <RuntimeHostConfigurationOption Include="System.Threading.ThreadPool.UnfairSemaphoreSpinLimit" Value="0" />
</ItemGroup>
```

(or `DOTNET_ThreadPool_UnfairSemaphoreSpinLimit=0`). Twenty rounds, two copies of each, alternating, the same build at pin fbc4a23, medians:

| | Per answer | Clock | Instructions per cycle | Other threads |
| --- | --- | --- | --- | --- |
| Default | 4.34, 4.365 ms | 4.77 GHz | 1.06 | 58% of a core |
| No spinning | 3.605, 3.625 ms | 5.06 GHz | 1.20 | 36% of a core |

17% less time for the same work. In shorter runs it was the same with 16 processors instead of 8 (4.24 to 3.60 ms), and four JavaScript threads gained 5% (1.185 to 1.12 ms).

The API service over HTTP, two runs of 5 s for each number:

| | Default | No spinning |
| --- | --- | --- |
| Model answers at once, 1 user | 177, 177 answers/s | 196, 198 answers/s |
| 10 users | 237, 236 | 258, 262 |
| 50 users | 225, 228 | 251, 248 |
| Model of realistic speed, first token with 1 to 100 users (median) | 407 to 412 ms | 407 to 417 ms |

The library cannot set this, only the application: `Bielu.LangChain.ApiService` and `spike/agent-cost` do. An application that does much other work on the pool should measure it, because a thread that sleeps takes a little longer to wake than one that spins.

`sh spike/agent-cost/run.sh` with it: 3.50 ms, Node 1.33 ms, **2.6 times**. All measurements before this section were made with spinning threads.

### CallbackManager.copy, and what types could save

`CallbackManager.copy` of LangChain makes both metadata objects again for every key, and filters both lists of tags for every tag. [`build/product/patch.mjs`](../build/product/patch.mjs) changes those lines when the product is built, so that they are made once. The result is the same: 50,000 random managers gave the same copies in Node (tags that repeat, `__proto__`, numeric and non-enumerable keys). Twenty rounds, two copies of each, alternating, no spinning, both built with pin fbc4a23:

| | Per answer |
| --- | --- |
| As published | 3.685, 3.69 ms |
| Patched | 3.595, 3.605 ms |

This changes the JavaScript, not the compiler. Node gains from the same patch: 1.42, 1.42, 1.40 ms became 1.37, 1.34, 1.35 ms. `run.sh` compares with LangChain as published: 3.58 ms against 1.34 ms, 2.7 times.

### A compiler that knows the types: not worth it

`copy` and `addMetadata` were written by hand in C# as a compiler that knows the types could emit them: properties by their place, objects from a template, direct calls. A probe, not for the product. Two versions: without any check, and with the checks that a correct compiler has to make (the name at each place, no accessor, the type of each object and array, prototypes not changed). Both sides make the metadata once, as the patch above does, so only the use of types differs. Ten rounds, alternating, the same files for all:

| | Per answer |
| --- | --- |
| Compiled, two copies | 3.85, 3.80 ms |
| By hand, with checks, two copies | 3.785, 3.775 ms |
| By hand, without checks | 3.765 ms |

About 0.045 ms less with checks and 0.06 ms without, not more than the two copies of the baseline differ. The rule set before was: 0.13 ms or more is worth a prototype of such a compiler, 0.07 ms or less is not. So it is not started.

A first test had given 0.22 ms (3.705, 3.63 to 3.465, 3.42 ms, 8 rounds). Its baseline was `copy` as published, so most of that was the better algorithm, which the patch now has.

What these two functions can show is limited: with the patch they take little time. But the rest of the profile is flat, the largest gap to Node of one function is 0.08 ms, so no other function would show more.

### Built chains are used again

Our own facade made the whole agent (`createAgent`, its tools, its graph) for every call: 0.19 ms in the profile. Now it keeps built chains by their description and gives one to the next call with the same description (`src/Bielu.LangChain/typescript/reuse.ts`). The model and the tools look up their C# functions when they are called, so a chain that is used again calls those of the present call.

- A chain serves one call at a time, and is kept only after a call that succeeded: after a failure or a stream that was left early, something of that call may still run.
- A chain with a model of a provider package (OpenAI, Anthropic) is not kept. Its description holds the key of the service.
- 32 descriptions are kept, with up to 16 chains each. An idle agent with two tools takes about 70 KB; the full pool about 35 MB for each JavaScript thread. 100 more descriptions added nothing.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | Chains used again |
| --- | --- | --- |
| Per answer, two copies | 3.585, 3.56 ms | 3.475, 3.43 ms |
| Allocated per answer | 3,384 KB | 3,186 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 1.145 ms | 0.995 ms |
| API service over HTTP, instant model, 1 user, median of 3 rounds | 187 answers/s | 196 answers/s |
| the same, 10 users | 262 answers/s | 280 answers/s |
| the same, 50 users | 249 answers/s | 257 answers/s |

With a model that takes its time (200 ms, then 15 ms for each token) the HTTP numbers do not change: the model decides them.

Node runs the same facade and gains too: 1.45 to 1.36 ms, median of 4 runs. `run.sh`, three runs: 3.38, 3.45, 3.44 ms against 1.32, 1.39, 1.34 ms, 2.6 times.

**Tried with it and dropped: reading the JSON of each chunk on the thread of the caller** instead of the JavaScript thread. Five rounds, medians: 3.60 ms before, 3.69 ms with it, and with both changes 3.49 ms against 3.48 ms for the chains alone. It moves work to another thread and saves nothing.

### No callback manager only to look for a tracer

`runWithConfig` of `@langchain/core` runs for each step and each piece of a stream, and took 0.40 ms of an answer. It made a whole callback manager (0.21 ms) only to ask it for a LangSmith tracer, and then, without one, a `RunTree` as a placeholder (0.15 ms). Two patches in `build/product/patch.mjs`:

- No manager when tracing is off and no handler is a LangSmith tracer: there is none to find then. Hooks, plain objects as handlers and subclasses of the manager go the old way.
- `RunTree` sets its 31 fields to undefined by assignment, not with a property descriptor for each.

The original and the patched code gave the same store for 20,000 random configurations in Node, with tracing on and off, tracers, hooks, context variables and nested runs.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | Patched |
| --- | --- | --- |
| Per answer, two copies | 3.43, 3.45 ms | 3.31, 3.28 ms |
| Allocated per answer | 3,186 KB | 3,023 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.995 ms | 0.95 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 194 / 278 / 252 answers/s | 202 / 285 / 257 answers/s |

Node gains from the patches too: with this one and that of `CallbackManager.copy` 1.37 became 1.255 ms (median of 4 runs). `run.sh`, which gives Node LangChain as published: 3.41 against 1.36 ms, 2.5 times; one run, because another program disturbed the next two.

The profile also shows what the time without a name is, 15% of an answer: the allocator of the runtime (8.6%), clearing new memory (5%) and reaching the data of the thread for it (2.4%). It is the price of 3 MB of garbage per answer, no separate thing to fix.

### Streamed tokens straight to our handler

The stream of an agent (`AgentRunnable` in `agents.ts`) gets its tokens from a callback handler. LangChain puts each event for a handler into a queue for handlers in the background, and the queue, its promises and the functions around them cost more than the handler, which only puts a message in a list. With `awaitHandlers` LangChain calls the handler at once; the stream handlers of LangGraph do the same. The handler also says now that it has no use for the events of the graph's steps (`ignoreChain`, `ignoreRetriever`, `ignoreCustomEvent`).

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | At once |
| --- | --- | --- |
| Per answer, two copies | 3.21, 3.205 ms | 2.93, 2.93 ms |
| Allocated per answer | 3,023 KB | 2,817 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.90 ms | 0.84 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 221 / 306 / 274 answers/s | 241 / 336 / 307 answers/s |

Node runs the same facade and gains too: 1.25 to 1.20 ms (4 runs). `run.sh`, three runs: 2.75, 2.78, 2.84 ms against 1.19, 1.20, 1.24 ms, 2.3 times.

**Tried on top of it and dropped: less copying in `ensureLangGraphConfig`** of `@langchain/langgraph`. It copies the callback manager of the surrounding run, and then often merges that copy into another new one. A patch that copied only when nothing was merged gave the same result for 30,000 random configurations in Node, but 2.925, 2.92 ms against 2.93, 2.93 ms: 0.3%, below the 0.5% that a change must bring.

### One handler per stream

The handler of the stream was a plain object. LangChain wraps such an object in a new handler, with a class and an id of its own, each time it sets up callbacks from it, which was for each step and each piece of a stream. It also kept `runWithConfig` from skipping the callback manager (above), because plain objects go the old way there. `agents.ts` now makes the real handler itself, once per stream, with the function that LangChain uses (`BaseCallbackHandler.fromMethods`).

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | One handler |
| --- | --- | --- |
| Per answer, two copies | 2.83, 2.855 ms | 2.76, 2.755 ms |
| Allocated per answer | 2,817 KB | 2,730 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.835 ms | 0.80 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 242 / 342 / 305 answers/s | 248 / 356 / 315 answers/s |

**Node gains more than .NET**: 1.225 to 1.10 ms (4 runs), because making a class is dear there. So `run.sh` gives 2.70 to 2.72 ms against 1.06 to 1.09 ms, 2.5 times, and before this change it was 2.3 times: an answer is faster, but not nearer to Node.

### The ids of tasks from .NET's hash

LangGraph names each task with a version 5 UUID, the SHA-1 of a namespace and a text. The hash itself was .NET's already, but the way to it was compiled JavaScript: a regular expression that cuts the namespace into bytes, `unescape(encodeURIComponent(...))`, three typed arrays and a table for the text of the result. A patch of `uuid5` in `@langchain/langgraph-checkpoint` gives both texts to `node:crypto` and cuts the id from its hexadecimal result. A namespace that is not a UUID, or a text with surrogates (emoji), goes the old way.

The patched and the original code gave the same ids for 20,000 random texts and namespaces, in Node and compiled.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | From the hash |
| --- | --- | --- |
| Per answer, two copies | 2.75, 2.745 ms | 2.695, 2.68 ms |
| Allocated per answer | 2,730 KB | 2,658 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.805 ms | 0.77 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 251 / 350 / 316 answers/s | 251 / 363 / 322 answers/s |

Node does not gain from this one: 0.98 ms with and without it (4 runs, with all patches of the product build). `run.sh`, three runs: 2.65, 2.65, 2.72 ms against 1.08, 1.10, 1.08 ms, 2.4 to 2.5 times.

### No exceptions for what is expected

An exception costs far more in .NET than in Node. An answer threw two kinds that its own code then caught or dropped, and patches of the product build avoid them:

- `fromAsyncGenerator` of `@langchain/core` closed a stream at its end and then still gave it an item. That threw each time, and the stream dropped the error, because it was closed. Now it returns after it closed.
- LangGraph read the channels of untracked values also when they were empty, and caught the exception. The agent has such channels, and reads them for each step. Now an empty one is skipped before it is read. Subclasses with a `get` of their own go the old way.

The patched and the original code did the same in 20,600 random cases in Node, 8,620 of them with errors: channels of four kinds, and streams that end, fail, are cancelled or are read ahead.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | Without the exceptions |
| --- | --- | --- |
| Per answer, two copies | 2.67, 2.685 ms | 2.58, 2.56 ms |
| Allocated per answer | 2,658 KB | 2,639 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.775 ms | 0.75 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 252 / 359 / 324 answers/s | 262 / 377 / 333 answers/s |

Node gains too, with all patches of the product build: 0.945 to 0.91 ms (4 runs). `run.sh`, three runs: 2.52, 2.56, 2.52 ms against 1.09, 1.08, 1.06 ms, 2.3 to 2.4 times. The profile of the sampler showed 0.05 ms for the exceptions and they cost 0.1: it does not see all of the unwinding.

### Text crosses the boundary without JSON

Each piece of text that a model streams crossed the boundary between C# and JavaScript twice as JSON: from the client in C# to LangChain, and from LangChain back to the caller. Both sides wrote it and read it again. Now both callbacks have a second argument that says that the piece is plain text, and such a piece goes over as it is. Tool calls, results of tools and all other values are JSON as before.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | Text as it is |
| --- | --- | --- |
| Per answer, two copies | 2.56, 2.575 ms | 2.465, 2.45 ms |
| Allocated per answer | 2,639 KB | 2,538 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.75 ms | 0.72 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 259 / 380 / 338 answers/s | 272 / 396 / 350 answers/s |

Node does not gain: 0.91 and 0.90 ms (4 runs, with all patches of the product build). `run.sh`, three runs: 2.38, 2.48, 2.41 ms against 1.10, 1.07, 1.04 ms, 2.2 to 2.3 times.

### A placeholder instead of a whole run tree

Without a tracer, `runWithConfig` of `@langchain/core` made a whole `RunTree` of LangSmith for each step, as a place to keep the settings of the step: an id, a start time in three forms, addresses and a project from the environment, a client. LangChain reads two of its fields. A patch puts an object there with these two, `extra` and `tracingEnabled`, that is a `RunTree` in all other ways: its other fields are made, all at once, when one of them is read or set, when a child is made or when it is copied. Its start time is the time at which it was made.

Original and patched code gave the same 48,983 results in Node, with tracing off and with it on: reading and setting fields, copies, children, context variables, nested runs, and `traceable` of LangSmith around and inside runnables. A smaller check gave the expected results compiled.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | Placeholder |
| --- | --- | --- |
| Per answer, two copies | 2.45, 2.44 ms | 2.325, 2.32 ms |
| Allocated per answer | 2,538 KB | 2,454 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.72 ms | 0.68 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 270 / 397 / 349 answers/s | 284 / 415 / 370 answers/s |

Node gains too: 0.89 to 0.82 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 2.30, 2.29, 2.26 ms against 1.05, 1.05, 1.04 ms, 2.2 times.

### No description of a sequence that nobody reads

`RunnableSequence.invoke` described itself and all its steps as JSON for the event of its start, also when every handler ignores such events, as the handler of the message stream does. A patch leaves the description out when the callback manager is LangChain's own and all its handlers have `ignoreChain` set. The other places that make a description are not patched: together they cost about 0.01 ms per answer.

Original and patched code gave the same results and events in 6,000 random runs in Node: nested sequences, errors, handlers that do and do not ignore the events, and tracers.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | No unread description |
| --- | --- | --- |
| Per answer, two copies | 2.335, 2.33 ms | 2.26, 2.265 ms |
| Allocated per answer | 2,454 KB | 2,411 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.675 ms | 0.66 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 284 / 411 / 366 answers/s | 283 / 423 / 376 answers/s |

Node gains too: 0.82 to 0.795 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 2.26, 2.26, 2.24 ms against 1.07, 1.07, 1.04 ms, 2.1 to 2.2 times.

Tried and dropped: `mergeConfigs`, `ensureConfig` and `patchConfig` with plain loops instead of lists of entries, closures and sets. The results were the same in 40,000 random cases, but so was the time: 2.31, 2.32 ms against 2.31, 2.33 ms in a screen of two rounds. The twenty rounds were not run.

### No copy of the settings for LangGraph's own small steps

LangGraph merges the ambient settings and those passed in into a new copy for each `RunnableCallable`, ten times per answer of the agent. Seven of these calls are LangGraph's own: a write to a channel, the function that turns the result of a node into updates, and the check for a `Command` after each node with the branch around it. They use nothing of the settings but the send function. A patch marks these steps, and they get the settings as they came. Everything that runs code of the user, such as a node, the path function of a branch or a mapper of a `ChannelWrite` that the user made, keeps the full preparation, and so does a call without a send function.

Original and patched code gave the same results, events and settings as seen by code of the user in 2,900 random runs in Node: graphs in graphs, commands, `Send`, branches, errors, checkpoints, streams, ambient settings, and channel writes on their own.

Twenty rounds, two copies of each, alternating, pin fbc4a23 (not moved):

| | Before | Without the copies |
| --- | --- | --- |
| Per answer, two copies | 2.27, 2.28 ms | 2.10, 2.135 ms |
| Allocated per answer | 2,411 KB | 2,158 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.655 ms | 0.605 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 287 / 427 / 378 answers/s | 298 / 454 / 401 answers/s |

Node gains too: 0.79 to 0.72 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 2.11, 2.04, 2.14 ms against 1.06, 1.10, 1.03 ms, about 2 times.

### Fewer objects for arrays and their patterns (item 137)

Timed on their own in a hot loop, the functions that prepare the settings are several times slower compiled than in Node, so it is not only cold code that costs time. Nanoseconds per operation, compiled at pin fbc4a23, compiled at pin cc4ea7b, and in Node:

| Operation | fbc4a23 | cc4ea7b | Node |
| --- | --- | --- | --- |
| Loop over `Object.entries` of 11 keys | 789 | 481 | 69 |
| `ensureConfig` | 1,332 | 1,000 | 135 |
| `patchConfig` | 1,535 | 1,215 | 341 |
| `mergeConfigs` | 1,431 | 1,403 | 406 |
| `CallbackManager.copy` | 1,237 | 1,177 | 135 |
| `{...o}` of 10 keys | 119 | 124 | 15 |
| `map` over 8 elements | 228 | 210 | 14 |
| `new` of a small class and a method call | 110 | 106 | 3 |

An answer reads 573 entries of objects. Each took four objects: the pair, a `List` in it, the storage of the list, and a cursor to read `[key, value]` from it. Item 137 leaves out the list and the cursor.

Twenty rounds, two copies of each, alternating:

| | Pin fbc4a23 | Pin cc4ea7b |
| --- | --- | --- |
| Per answer, two copies | 2.09, 2.105 ms | 2.01, 2.00 ms |
| Allocated per answer | 2,158 KB | 2,017 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.62 ms | 0.595 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 291 / 444 / 389 answers/s | 297 / 464 / 408 answers/s |

`run.sh`, which gives Node LangChain as published, three runs: 2.01, 2.02, 2.04 ms against 1.08, 1.11, 1.12 ms, 1.8 to 1.9 times. Node itself does not change: this is the runtime of the compiled code

The elements in the array itself were tried once before, at 4.2 ms per answer, and gained too little on their own. Together with the patterns, and with an answer at half that time, they pass.

### No child settings for LangGraph's own steps, no checkpoint for a read

Two more pieces of work whose results nobody uses:

- `RunnableSequence.invoke` made a callback manager and settings for each step. LangGraph's own steps that use only the send function (above) look at neither, so they get the settings of the sequence. When the value is a runnable, which such a step would run, the step gets its own settings as before.
- For a branch with a path function, `_localRead` applies the writes of the node to copies of the channels. It took the copies from a whole checkpoint made for it, with an id, a time, and copies of all versions. A patch takes the values from the channels directly. With a `DeltaChannel` among them it does what it did.

Original and patched code gave the same results, events and settings in 2,900 random runs of graphs in Node, and the same values in 20,000 random reads over eight kinds of channels.

Twenty rounds, two copies of each, alternating, pin cc4ea7b (not moved):

| | Before | Without them |
| --- | --- | --- |
| Per answer, two copies | 2.03, 2.03 ms | 1.96, 1.97 ms |
| Allocated per answer | 2,017 KB | 1,918 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.59 ms | 0.575 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 309 / 476 / 413 answers/s | 308 / 475 / 423 answers/s |

Node gains too: 0.755 to 0.71 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.96, 1.99, 1.93 ms against 1.09, 1.08, 1.09 ms, 1.8 times.

Tried and dropped, in the runtime: one array of arguments for all the calls that `map`, `filter` and the like make to a compiled callback, results of `map` made at their size, and the functions `resolve` and `reject` of a new promise without a delegate each. `map` over 8 elements took 162 instead of 222 ns in a hot loop and an answer allocated 86 KB less, but took as long as before: 2.03, 2.02 ms against 2.02, 2.03 ms in a screen of three rounds. The twenty rounds were not run.

### One handler needs no merging

Every run configures its callback manager, ten times per answer. At the end LangChain merges LangSmith tracers and drops handlers that are there twice, with two sets, three maps and several lists. In all ten there is one handler, the same for the run and its children, and it is no tracer, so nothing can be merged or dropped. A patch returns before that. Three smaller pieces of work go with it:

- the metadata for LangSmith, collected from the settings for each run, is made only when there is a tracer to read it;
- adding an empty list of tags does not copy the tags;
- metadata that is not given is not merged.

Original and patched code gave the same managers, down to which handlers are the same object, for 40,000 random combinations of handlers, tracers, managers, tags, metadata, hooks and environment in Node; 8,296 of them took the short way.

Twenty rounds, two copies of each, alternating, pin cc4ea7b (not moved):

| | Before | Without it |
| --- | --- | --- |
| Per answer, two copies | 1.93, 1.935 ms | 1.88, 1.89 ms |
| Allocated per answer | 1,918 KB | 1,812 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.56 ms | 0.53 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 313 / 487 / 426 answers/s | 321 / 507 / 446 answers/s |

Node gains less: 0.70 to 0.685 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.90, 1.88, 1.79 ms against 1.08, 1.12, 1.09 ms, 1.6 to 1.8 times.

### Tokens go straight to C#

The agent of the facade takes its messages from callbacks, so it has each token as a function call. It put them in a queue, a generator read the queue, LangChain wrapped the generator (and set the settings of the run again for each token), a `ReadableStream` read the wrapper, and its reader called a function of C#. On the other side, each piece from the model went through a generator and through LangChain's calls of handlers in general, to reach the one handler of the facade.

Now the agent calls the function of C# at once (`streamTo`), and the model hands its pieces to the handler at once when that is the only one. An agent that is a step of a chain still streams the old way, and with other handlers, such as a LangSmith tracer, the model still calls all of them through LangChain.

The old and new facade gave the same calls to C#, answers and errors for 2,992 of 3,000 scripted calls in Node, with failing models and tools among them. In the other 8 the function that receives the messages throws; there only what the run still does in the background differs. The function of C# never throws.

Twenty rounds, two copies of each, alternating, pin cc4ea7b (not moved):

| | Before | Straight to C# |
| --- | --- | --- |
| Per answer, two copies | 1.98, 1.96 ms | 1.66, 1.67 ms |
| Allocated per answer | 1,812 KB | 1,403 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.56 ms | 0.47 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 303 / 494 / 435 answers/s | 342 / 595 / 521 answers/s |

Node runs the same facade and gains too: 0.705 to 0.61 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.61, 1.70, 1.64 ms against 1.05, 1.05, 1.03 ms, 1.5 to 1.6 times.

Tried and dropped: `raceWithSignal`, which races each step with the abort signal, made of one promise instead of a catch, a race and a finally. 1.98, 1.94 ms against 1.99, 1.965 ms in twenty rounds: one copy was above one baseline. It also changed the order in which parallel branches of a graph take turns. (Kept later, together with a direct check of what a node returns and with errors and aborts at their old turns: see "One promise for each node".)

### invoke of a graph without its streams

`invoke` of a graph starts `stream` and keeps the last value. On the way from the generator that makes the values to the loop in `invoke`, two `ReadableStream`s and a pump between them carried each value, although nobody else can see them. A patch lets `invoke` read the generator itself, with the same settings and abort signal. A subclass with its own `stream` is called as before, and `stream` itself does not change.

Original and patched code gave the same results and errors in 2,500 random graphs in Node, with aborts, timeouts, interrupts and other stream modes among them, and the same events in all runs that succeed. In 3 runs that the caller aborts, the handlers now get the error event of the graph, which the original lost. The facade passes no abort signal.

Twenty rounds, two copies of each, alternating, pin cc4ea7b (not moved):

| | Before | Without the streams |
| --- | --- | --- |
| Per answer, two copies | 1.675, 1.685 ms | 1.635, 1.63 ms |
| Allocated per answer | 1,403 KB | 1,358 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.46 ms | 0.455 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 326 / 589 / 507 answers/s | 350 / 625 / 535 answers/s |

Another program used the processor during the last three of the twenty rounds; the 17 rounds before give the same gain, 1.67, 1.68 to 1.63, 1.62 ms. The timings with four threads, over HTTP and against Node were taken again later on a quiet machine. Over HTTP one of the runs before the change with one user was slow (287 answers/s; the others 326 and 352), so the gain there is not certain.

Node gains too: 0.61 to 0.57 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.64, 1.67, 1.76 ms against 0.98, 1.00, 0.96 ms, 1.7 to 1.8 times.

### Less work for each step of a graph

Four small savings in LangGraph, each too small to prove alone, measured together:

- The id of a checkpoint (a version 6 UUID) was made as the bytes of version 1, put in another order in new bytes, and written as text. A patch writes the text at once.
- The tasks of a step were sorted with a key made for each. A step with one task has nothing to sort.
- Each task made a new `RunnableSequence` of the same node and writers. It is now kept while the node, its writers and its trace policy stay the same.
- `messagesStateReducer` made a map and two sets of ids to merge messages. One new message, the usual case, needs none of them.

60,000 ids are the same as before apart from their random digits, in Node and compiled. 2,500 random graphs give the same results, errors, events and order in Node, and 60,000 random merges of messages, with removals, duplicate ids and errors, give the same lists.

Twenty rounds, two copies of each, alternating, pin cc4ea7b (not moved):

| | Before | With the four savings |
| --- | --- | --- |
| Per answer, two copies | 1.62, 1.615 ms | 1.59, 1.58 ms |
| Allocated per answer | 1,358 KB | 1,312 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.46 ms | 0.44 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 351 / 629 / 540 answers/s | 353 / 627 / 551 answers/s |

Over HTTP the difference is within the noise. The first of the four was also measured alone, twice, but a game used the processor each time (1.74, 1.73 to 1.725, 1.72 ms, and 1.755, 1.77 to 1.745, 1.755 ms), so those runs do not count.

With all patches of the product build, Node took 0.60 to 0.75 ms before and 0.61 to 0.75 ms after (4 runs each), too noisy to show a difference. `run.sh`, which gives Node LangChain as published, three runs: 1.56, 1.56, 1.51 ms against 0.97, 0.98, 1.21 ms, about 1.6 times by the medians.

### No events that nobody reads

After each step LangGraph made events for the stream modes `updates` and `tasks`, and dropped them when nobody streams those modes, as in `invoke`. A patch makes them only for a mode that is streamed. Two small savings were measured with it:

- The values after a step are collected without an async loop, because the generator that makes them never waits.
- The id of each run (a version 7 UUID) is written as text at once, not made as bytes first.

2,500 random graphs with different stream modes give the same results, errors, events and chunks in Node. In one of them, with parallel steps, two events come in another order. 60,000 ids are the same as the original code makes from the same time, counter and random digits, in Node and compiled.

Two copies of each, alternating, pin cc4ea7b (not moved). A game started during the last of the twenty rounds, so these are the medians of the 19 rounds before it:

| | Before | Without the unread events |
| --- | --- | --- |
| Per answer, two copies | 1.60, 1.62 ms | 1.58, 1.59 ms |
| Allocated per answer | 1,312 KB | 1,270 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.455 ms | 0.44 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 357 / 646 / 551 answers/s | 363 / 660 / 568 answers/s |

The gain is close to the bar of 0.5%, and the rounds were less even than usual (1.48 to 2.55 ms). The timings with four threads, over HTTP and against Node were taken again later, on a quiet machine.

Node gains more: 0.57 to 0.53 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.51, 1.50, 1.47 ms against 1.01, 0.99, 1.00 ms, 1.5 times.

### Numbers as text without a BigInteger (item 138)

The runtime wrote a number in another radix, as in `toString(16)`, by way of a `BigInteger`: one division of it for each digit, also for a number of four digits. The ids that the patches above write as text call it several times per answer. Whole numbers of up to 64 bits now get their digits directly; larger ones go the old way. In the profile its cost went from 0.023 to 0.005 ms per answer. Node has no such slow way, so it gains nothing.

Twenty rounds, two copies of each, alternating, LangChain built twice from the same sources:

| | Pin cc4ea7b | Pin 2c2bb3b |
| --- | --- | --- |
| Per answer, two copies | 1.505, 1.51 ms | 1.485, 1.485 ms |
| Allocated per answer | 1,270 KB | 1,255 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.415 ms | 0.41 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 375 / 669 / 586 answers/s | 373 / 691 / 586 answers/s |

With four threads and over HTTP the difference is within the noise. `run.sh`, which gives Node LangChain as published, three runs: 1.39, 1.41, 1.39 ms against 0.94, 0.97, 0.97 ms, 1.4 to 1.5 times. A service of Windows used about two cores for a moment towards the end of the HTTP rounds or the start of `run.sh`; the twenty rounds were not touched.

Looked at in the profile and not built:

- The checkpoint after each step when nothing stores it: LangGraph already leaves out the values of the channels then, and only small things are left.
- Lookups of properties that miss the first entry of the inline cache: 0.16 ms per answer, but spread over 286 functions, of which the top 20 have a third.

### Text goes straight from the model to the caller

Each piece of text that a model in C# streams went to the JavaScript thread, through the callback handler and back to C#, where the caller reads it. JavaScript only added it to the text of the answer. When C# streams an agent, the pieces now go from the model to the caller at once, and JavaScript gets the whole text when the model is done. Tool calls, results of tools and all other messages go through JavaScript as before, and so does the text of an agent that is a step of a chain, of a model on its own, and of a model of a provider package. A piece with text and a tool call is split, so the order stays.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | Straight to the caller |
| --- | --- | --- |
| Per answer, two copies | 1.44, 1.43 ms | 1.41, 1.41 ms |
| Allocated per answer | 1,255 KB | 1,227 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.405 ms | 0.40 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 385 / 707 / 600 answers/s | 376 / 699 / 602 answers/s |
| The same, time to the first token, 10 / 50 users | 14 / 82 ms | 12 / 67 ms |

The first token comes sooner when the JavaScript thread is busy. With one user and an instant model the API service answers about 2% fewer requests, in all three rounds; why was not looked into. With a model that takes 200 ms to begin and 15 ms per token, 50 and 100 users at once, nothing changes: 405 and 406 ms to the first token before and after. The JavaScript thread is not busy enough there for a piece to wait.

`run.sh`, which gives Node LangChain as published, three runs: 1.42, 1.40, 1.43 ms against 0.95, 0.94, 0.93 ms, 1.5 times. Node still sends each piece through JavaScript there, as it has no other way. A service of Windows used about two cores for about a minute of the twenty rounds.

### A lighter read of the state after a node, and less on the JavaScript thread

After each node of the agent a branch chooses the next step. It reads the state with what the node just wrote, and for that LangGraph ran the machinery that ends a step over copies of the written channels. For the two plain kinds of channel (`LastValue` and `BinaryOperatorAggregate`) all of that comes down to updating the copy, which a patch now does at once. Any other kind of channel, and an update that is refused, goes the full way.

Two changes of our own C# are measured with it. Messages that JavaScript hands over as JSON are read by the caller, not on the JavaScript thread, and an export of the facade is looked up once, not by reflection for each call. Alone these two gave nothing that twenty rounds could show: 1.405, 1.395 ms before and 1.405, 1.39 ms after.

20,000 random reads of the state and 2,500 random graphs, with aborts, timeouts, interrupts and stream modes, give the same results, errors, events and order in Node.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.41, 1.41 ms | 1.375, 1.37 ms |
| Allocated per answer | 1,227 KB | 1,206 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.40 ms | 0.39 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 368 / 681 / 603 answers/s | 380 / 724 / 621 answers/s |

Node gains too: 0.505 to 0.485 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.35, 1.38, 1.36 ms against 0.96, 0.98, 0.95 ms, 1.4 times.

### One promise for each node, and a direct check of what a node returns

LangChain races every node with the abort signal of the run. For that it made an async function, a `catch`, a race of two promises and a `finally`; one promise now does the same. And what a node returns is checked against the schema of the state with a set of the keys, a `Promise.all` and an async function for each key. A node mostly writes one key, and most schemas answer at once, so that case now goes straight through.

A value now arrives after 2 turns of the microtask queue, not 7. An error still takes 7 turns and an abort 6, as before: when they came sooner, the callbacks saw other errors.

2,500 random graphs in Node, with aborts, timeouts, interrupts and stream modes, give the same results and streamed chunks. The check alone also gives the same events. With the race the events differ in 49 of the 1,201 runs that fail: a node can now finish just before an abort that used to cut it off, and the error of the whole run is reported in 559 runs, not 552. LangGraph as published leaves that error out in 649 of the 1,201, depending on the moment of the abort. No run reports it twice. The order of events also differs in some of the runs.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.385, 1.39 ms | 1.33, 1.33 ms |
| Allocated per answer | 1,206 KB | 1,149 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.385 ms | 0.38 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 377 / 704 / 613 answers/s | 384 / 737 / 624 answers/s |

Node with the same patches gains nothing that can be measured: 0.48 ms before and after (median of 4 runs). `run.sh`, which gives Node LangChain as published, three runs: 1.32, 1.33, 1.30 ms against 0.95, 0.95, 0.94 ms, 1.4 times.

### No promises for events that every handler ignores

At the start and the end of each run LangChain tells the callback handlers, with a `Promise.all` over all of them and an async function for each. The handler that streams tokens ignores those events, so when every handler does, this is now skipped. And `getCallbackManagerForConfig`, which each run calls, was async but never waits; it is a plain function now. All its callers await it, and to await a value takes the same one turn of the microtask queue.

Nothing changes in behaviour: 2,500 random graphs and 1,500 runs of real agents in Node, with tools, errors, aborts and handlers that ignore chains or not, give the same results and the same events in the same order.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.33, 1.33 ms | 1.30, 1.31 ms |
| Allocated per answer | 1,149 KB | 1,123 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.38 ms | 0.37 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 385 / 728 / 624 answers/s | 387 / 744 / 653 answers/s |

Node with the same patches does not gain: 0.47 ms before and after (median of 4 runs). `run.sh`, which gives Node LangChain as published, three runs: 1.31, 1.32, 1.26 ms against 1.00, 0.99, 0.97 ms, 1.3 times.

Left out, because they change the order of events in some runs: the same kind of change to the async functions around `consumeCallback`, around the function of a node (in LangGraph and in the agent) and around the write of what a node returned. Each is an async function that only calls another one, and without it the value comes three turns sooner. They were not measured.

### Random task ids when nothing can be resumed

LangGraph names each task with a SHA-1 of its place in the graph and the id of the checkpoint, so that a run that is resumed finds its tasks again. Without a checkpointer nothing can be resumed, and the id of the checkpoint is random, so the hash is as good as a random id. The loop of a run without a checkpointer, its own or one of a graph around it, now asks for random ids, in the same form (a UUID with version 5).

`getState` and `updateState` prepare tasks as well, do not pass on the checkpointer and match the tasks by id. That is why the loop has to ask, and everything else keeps the hash.

2,500 random graphs with a checkpointer, the same graphs without one, and 1,500 runs of real agents in Node give the same results and the same events in the same order. The ids are unique, are the same in the stream, the namespace and the settings of a node, and an interrupted graph inside another one still resumes.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.29, 1.29 ms | 1.25, 1.245 ms |
| Allocated per answer | 1,123 KB | 1,108 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.36 ms | 0.35 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 393 / 767 / 652 answers/s | 398 / 778 / 656 answers/s |

Node gains more: 0.46 to 0.42 ms (4 runs, with all patches of the product build). `run.sh`, which gives Node LangChain as published, three runs: 1.24, 1.24, 1.23 ms against 0.98, 0.94, 0.94 ms, 1.3 times.

### Input messages made once, and less for a checkpointer that is not there

The facade passed the conversation to the agent as plain objects. LangGraph made a message of each of them three times: twice to see whether it has an id, and once for the state. The facade now makes the messages, once. What cannot be a message is passed on as it is, so that LangGraph refuses it with its own error.

Four small patches of LangGraph are measured with it:

- A list of messages that all have an id is not copied to look for ones without.
- The settings for the writes of a task are made only when there is a checkpointer to read them.
- Without a checkpointer the checkpoint of a step keeps the time of the first one, which nobody sees.
- Two versions of a channel that are numbers are compared directly.

In Node all of these give the same results, events and order: 1,500 conversations through the facade, 553 of which are refused; 4,000 runs with messages of many forms, with missing, empty and repeated ids, removals and overwrites; 2,500 random graphs with and without a checkpointer; and 1,500 runs of real agents.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.25, 1.26 ms | 1.22, 1.23 ms |
| Allocated per answer | 1,108 KB | 1,084 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.35 ms | 0.345 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 395 / 785 / 676 answers/s | 400 / 794 / 666 answers/s |

Over HTTP the difference is within the noise. A first version without the change of the facade gave 1.24, 1.235 ms against 1.25, 1.25 ms: its shortcut for messages did not know the form that the facade sent, and never applied.

Node with the same facade and patches: 0.43 to 0.415 ms (4 runs). `run.sh`, which gives Node LangChain as published, three runs: 1.20, 1.22, 1.19 ms against 0.96, 0.97, 0.97 ms, 1.2 times.

Tried and dropped: callback managers made with their contents in one go, in `@langchain/core`. An answer copies 12 managers and makes 12 for what runs inside, each first empty and then filled. Made at once they gave the same results in 60,000 random sequences, and 17 KB less was allocated, but the time did not fall: 1.22, 1.22 ms against 1.21, 1.21 ms in a screen of three rounds. The full twenty rounds were not run. The profile showed a saving of 0.005 ms at most.

### Only the last state for `invoke`, and no check without a rule

After each step LangGraph read the whole state and sent it through a ReadableStream, with a note on the checkpoint before it. `invoke` reads that stream, drops the notes and returns the last state. Now a run of `invoke` with the stream mode `values` keeps the last state and sends nothing. Interrupts still go through the stream. With other stream modes, with subgraphs streamed or a version of the stream events asked for, everything stays as it was.

Two small patches are measured with it:

- The two schemas of `MessagesValue` are `z.custom()` without a rule. They accept every value and return it as it is, and ran on the output of each node. Now only an undefined value goes through them, because one has a default.
- Run ids of the same millisecond start with the same text, up to 64 of them. It is kept, not made again.

**One change of behaviour:** LangChain does not always report the error of a whole run that was aborted. It now does so in 23 more of the 1,201 failed runs of 2,500 random graphs, and in none fewer. Callbacks of runs that go in parallel, as in `batch`, may come in another order. Otherwise the results, events and order are the same in Node: 4,000 graphs run by `invoke` in all stream modes, with interrupts, aborts and nested graphs; the 2,500 graphs with and without a checkpointer; 1,500 runs of real agents; 4,000 runs with messages of many forms; and 60,000 ids with the same clock and random numbers.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.235, 1.22 ms | 1.14, 1.135 ms |
| Allocated per answer | 1,084 KB | 1,022 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.34 ms | 0.32 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 405 / 809 / 678 answers/s | 413 / 860 / 735 answers/s |

With 50 users one of the three rounds after the change gave 639 answers/s.

Node with the same patches: 0.40 to 0.38 ms (4 runs). `run.sh`, which gives Node LangChain as published, three runs: 1.11, 1.17, 1.12 ms against 0.94, 0.95, 0.94 ms, 1.2 times.

### No signal that nobody can reach, and no descriptions that nobody reads

`stream` of LangGraph makes an AbortController, with which the caller can stop the stream. `invoke` goes the same way, but gives the controller to nobody. Still each step combined its signal with a new one, and each read of the run raced with it. Now `invoke` makes none. A signal of the caller works as before. When the surrounding run has a signal, the controller stays, because it hides that signal from the inner run.

Measured with it:

- The model, the tools and the runnables were described as JSON for the events of their start. Now only when a handler reads them.
- `message.text` of a message with plain text brought the text through three formats of content blocks. Now it is returned as it is.
- `ensureConfig` copies settings that are complete with one spread, not with a list of entries and a closure for each. An answer has 22 such calls, and 13 of them are complete.
- The nodes of a step and its values come as lists, not through generators, and the four variables that turn tracing on are read without a list. These and the spread alone gave 0.9% in a screen of three rounds.

**What differs:** a node finds `signal` as the last key of its settings, not in the middle. In 2 of 2,500 random graphs and in 3 of 4,000 graphs run by `invoke`, all with steps or runs in parallel or nested, some events come in another order. The results are the same in Node in all of them, and in 1,500 runs of real agents, 4,000 runs with messages of many forms, 60,000 random settings and the text of 60,000 random messages.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, two copies | 1.14, 1.135 ms | 1.09, 1.09 ms |
| Allocated per answer | 1,022 KB | 962 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.32 ms | 0.30 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 419 / 867 / 731 answers/s | 417 / 901 / 751 answers/s |

Node with the same patches: 0.39 to 0.36 ms (4 runs). `run.sh`, which gives Node LangChain as published, three runs: 1.10, 1.08, 1.07 ms against 0.95, 0.93, 0.95 ms, 1.15 times.

### No callback handler for our own model and tools

The stream of an agent took its messages from a callback handler: tokens, the tool calls of a turn and the results of tools. It was the only handler, but for it LangChain made a manager of callbacks for each step, run and tool, and sent it the events. In the profile that was up to 0.15 ms of 1.09 ms.

The model and the tools of such an agent are our own code. Now they hand over their messages themselves, through a `Listener` (`listener.ts`) that the agent sets for the time of a run. One is enough, because a chain serves one call at a time. The handler stays for models of a provider package and for an agent inside a chain. LangChain names a message after its run in the callbacks; without them the model gives its message such an id itself.

The old and the new wrapper gave the same in Node in 1,500 conversations, also in the order of the messages: tools in parallel that finish in another order, tools and models that fail, unknown tools, callers that stop in the middle, agents in chains, batches, and 300 runs with another handler.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 1.09, 1.10 ms | **0.965, 0.95 ms** |
| Allocated per answer | 962 KB | 827 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.31 ms | 0.26 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 422 / 881 / 755 answers/s | 462 / 1,048 / 862 answers/s |

**This moves the target.** The benchmark on Node runs the same wrapper, so Node gains too, and more:

| Node, median of 4 runs | Old wrapper | New wrapper |
| --- | --- | --- |
| LangChain as published | 0.95 ms | 0.635 ms |
| With the patches of the product build | 0.36 ms | 0.275 ms |

`run.sh`, three runs: 0.96, 0.96, 0.93 ms against 0.65, 0.64, 0.63 ms, 1.5 times. It was 1.15 times before, with a slower answer on both sides. Compare only runs with the same wrapper.

### No stream for one value, and no work for callbacks that are not there

`invoke` takes the last state of a run, and the interrupts. It got them through a `ReadableStream`, which was made, filled, read and closed for each answer. Now the run puts them in a list (`CollectedValues`), which is read when the run is over. A nested graph that streams to its parent does so as before.

Measured with it, all of it work without a reader since there is no callback handler:

- `_configureSync` collected the metadata for tracing before it saw that there is no manager to give it to.
- Each step of a sequence got its settings through `patchConfig`, which makes settings complete that are complete already. Without callbacks they are copied (`copyOwnConfig`).
- The settings of a task had a `store` without a value when the graph has none, and settings with such a value are copied key by key.
- Without a checkpointer the writes of a task went through a filter and two copies.

**What differs:**

- Some events of cancelled runs, or of steps and runs in parallel, come in another order: in 15 of 1,500 runs of agents, 5 of 2,500 random graphs and 6 of 4,000 graphs run by `invoke`.
- In one of the 2,500 graphs, a run that failed, a callback got one more report of an "Abort" error. No report went missing.

The results are the same in Node in all of them, and in 4,000 runs with messages of many forms, 60,000 random settings and 1,500 conversations through the wrapper (repeated later, see "A check that checked nothing").

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.985, 0.98 ms | **0.93, 0.93 ms** |
| Allocated per answer | 827 KB | 781 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.26 ms | 0.24 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 460 / 1,054 / 864 answers/s | 462 / 1,086 / 882 answers/s |

Node with the same patches: 0.28 to 0.27 ms (4 runs). `run.sh`, which gives Node LangChain as published, three runs: 0.91, 0.91, 0.89 ms against 0.63, 0.66, 0.65 ms, 1.4 times.

### The routers of the agent called as functions

After each turn of the model the agent looks at the last message, to call a tool or to finish. The function for it reads only the state. LangGraph ran it as a runnable in a runnable: settings were merged and copied three times and a context was entered. Now the agent marks its two routers (`langgraph.readsOnlyState`), and a branch calls a marked function at once. With callbacks, or when the run was aborted, it goes the old way, and so do the functions of others, which may read the settings.

Measured with it:

- `serverInfo` was set for each run, also without a value. Settings with an empty value are copied key by key, and that happened for each task. Now it is left out.
- `ensureConfig` copies key by key with a loop, not with a list of entries and a closure, and takes the short way also inside a run.
- The options of a model call were copied and then lost ten keys one by one. Now one pattern splits them.
- One update to a field that takes any value, as `messages` does, no longer goes through an asynchronous check that lets everything through.

Nothing differs in Node, also not in the order of the events: 4,000 graphs run by `invoke`, 2,500 random graphs with and without a checkpointer, 1,500 runs of agents, 4,000 runs with messages of many forms, 60,000 random settings, 1,500 conversations through the wrapper (repeated later, see "A check that checked nothing").

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.915, 0.905 ms | **0.84, 0.84 ms** |
| Allocated per answer | 781 KB | 688 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.245 ms | 0.225 ms |
| API service over HTTP, instant model, 1 / 10 / 50 users, median of 3 rounds | 459 / 1,090 / 890 answers/s | 470 / 1,160 / 971 answers/s |

Node with the same patches: 0.265 to 0.235 ms (4 runs). `run.sh`, which gives Node LangChain as published, three runs: 0.84, 0.82, 0.83 ms against 0.65, 0.66, 0.63 ms, 1.3 times.

### One merge per message, and the settings of a task in one step

The routers of the agent read only the last message. For it, all messages of the conversation were merged with the one that the task wrote, and merged again when the writes were applied. Now a router gets the written message itself, when it is one whole message with an id that is new. In all other cases the messages are merged as before.

Measured with it:

- The settings of a task were merged, made complete, copied, and copied again. `taskSettings` makes them in one step when they are complete already, there are no callbacks and the graph does not run inside another run.
- `getNode` keeps the node of the last task, and finds it without a copy of its writers. The node for the input was made again for each answer.
- `_applyWrites` lists the names of the channels once, not for each loop, and the highest version is found without a look at each name.

Nothing differs in Node, also not in the order of the events: 4,000 graphs run by `invoke`, 2,500 random graphs with and without a checkpointer, 1,500 runs of agents, 4,000 runs with messages of many forms, 60,000 random settings, 1,500 conversations through the wrapper.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.835, 0.84 ms | **0.80, 0.80 ms** |
| Allocated per answer | 688 KB | 645 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.235 ms | 0.22 ms |
| HTTP, 1 user, median of 5 | 477 answers/s | 470 answers/s |
| HTTP, 10 users, median of 5 | 1,174 answers/s | 1,200 answers/s |
| HTTP, 50 users, median of 5 | 995 answers/s | 1,028 answers/s |
| Node with all patches, median of 4 | 0.235 ms | 0.225 ms |

Over HTTP there is no gain with one user (the difference is within the noise), about 2% with 10 and 3% with 50. Against Node with LangChain as published (`run.sh`): 0.82–0.83 ms against 0.63–0.66 ms, about 1.3 times.

**A check that checked nothing.** For the two changes before this one, the 1,500 conversations through the wrapper ran with the new packages on both sides: the script was made for a change of the wrapper. Repeated with the packages of each side, from before those two changes to this one: nothing differs.

### Finished tasks handed over by a call: no gain, dropped

`PregelRunner` gets each finished task from an async generator. With a plain call instead, and the settings of a task copied once and not twice before it runs, three rounds with two copies gave 0.82, 0.83 ms before and 0.84, 0.83 ms after.

It also changed behaviour, because a task is committed a few promise steps earlier. With parallel tasks of which one fails, another one is aborted that finished in time before (events differed in up to 10 of 2,500 random graphs). In 55 of 1,500 runs of agents the results or events differed, for example a callback handler saw a tool message with its id already set. So the generator stays.

### Repeated checks and copies around the writes of a task

Small pieces of work inside one step, without a change to the number or the order of the promises:

- `ChannelWrite` finds out once for each run what each of its writes is. It was checked up to four times.
- `combineAbortSignals` returns a single signal without making a set and two arrays.
- `sanitizeUntrackedValuesInSend` copies a tool call only when it holds a value that has to be left out.
- `PregelLoop` does not count updates for delta channels when there are none.
- `emptyChannels` goes through the names without a check of each, and `uuid6` keeps the high part of the time, which changes every seven minutes.

Nothing differs in Node, also not in the order of the events: 4,000 graphs run by `invoke`, 2,500 random graphs with and without a checkpointer, 1,500 runs of agents, 4,000 runs with messages of many forms, 60,000 random settings, 1,500 conversations through the wrapper.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.83, 0.83 ms | **0.81, 0.82 ms** |
| The same, mean of the rounds | 0.828, 0.830 ms | 0.815, 0.818 ms |
| Allocated per answer | 645 KB | 629 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.22 ms | 0.22 ms |
| HTTP, 1 user, median of 3 | 459 answers/s | 488 answers/s |
| HTTP, 10 users, median of 3 | 1,184 answers/s | 1,243 answers/s |
| HTTP, 50 users, median of 3 | 1,030 answers/s | 1,063 answers/s |
| Node with all patches, median of 4 | 0.23 ms | 0.22 ms |

Against Node with LangChain as published (`run.sh`, three runs): 0.78–0.79 ms against 0.63–0.65 ms, about 1.2 times. With one user over HTTP the runs before the change spread from 406 to 486 answers/s, so that difference says little.

### Our own model and tools called without LangChain in between

A call of the model went through `invoke`, `generatePrompt`, `generate` and `_generateUncached` before it reached `HostChatModel`, and a call of a tool through `invoke`, `call` and the function that `tool()` makes. They prepare settings, callbacks and results for others to see. Our own model and tools now skip them and go straight to C# when nobody is there to see it (`isUnobserved` in `unobserved.ts`): no callbacks in the options or in the run around it, no handler from the environment or a hook, and no timeout.

The way through LangChain stays for all other cases, among them tools with a schema, a cache, and models of provider packages.

Nothing differs in 1,500 conversations through the wrapper, with failing, slow and parallel tools, stops by the caller, chains and an extra handler, also not in the order of what C# is asked. The comparison ran six times. One run differed in the order of one conversation, while three comparisons ran at once; the others did not. A first version did start parallel tools in another order when one of the calls had no id; now such a call takes the short way too.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.80, 0.80 ms | **0.73, 0.73 ms** |
| Allocated per answer | 629 KB | 571 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.21 ms | 0.19 ms |
| HTTP, 1 user, median of 3 | 493 answers/s | 511 answers/s |
| HTTP, 10 users, median of 3 | 1,246 answers/s | 1,356 answers/s |
| HTTP, 50 users, median of 3 | 1,038 answers/s | 1,197 answers/s |
| Node with all patches, median of 4 | 0.225 ms | 0.20 ms |

Against Node with LangChain as published (`run.sh`, three runs): 0.71–0.72 ms against 0.59–0.61 ms, about 1.2 times. Node runs the same wrapper, so this change makes it faster too: it took 0.63–0.65 ms before.

### One config copied as a whole, one message appended

- `mergeConfigs` copies a single config as a whole, not key by key. Configs with a `null`, with empty callbacks or with tags that are no array go the old way.
- `messagesStateReducer` puts one whole message after messages that are whole already, or in the place of the one with its id. It made sure of the form of each message twice before.
- `ensureMessageIds` leaves out channels that hold no messages, and knows a whole message by its class.
- `branchWriter` no longer copies the settings to add a tag: only mappers read it, and these writes have none.
- `_applyWrites` looks up each group of writes once.

In the benchmark the first two apply in three of four calls. Nothing differs in Node, also not in the order of the events: 4,000 graphs run by `invoke`, 2,500 random graphs with and without a checkpointer, 1,500 runs of agents, 4,000 runs with messages of many forms, 60,000 random settings, 1,500 conversations through the wrapper.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.725, 0.73 ms | **0.72, 0.72 ms** |
| The same, mean of the rounds | 0.727, 0.733 ms | 0.719, 0.717 ms |
| Allocated per answer | 571 KB | 564 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.19 ms | 0.19 ms |
| HTTP, 1 user, median of 3 | 511 answers/s | 521 answers/s |
| HTTP, 10 users, median of 3 | 1,361 answers/s | 1,369 answers/s |
| HTTP, 50 users, median of 3 | 1,164 answers/s | 1,182 answers/s |
| Node with all patches, median of 4 | 0.205 ms | 0.19 ms |

The gain is small: by the medians the closest pair is 0.7% apart, just above the bar of 0.5%, and the means are 1.6% apart. Against Node with LangChain as published (`run.sh`, three runs): 0.71–0.73 ms against 0.60–0.61 ms, about 1.2 times, the same as before this change.

### `invoke` reads the run itself

`invoke` of a graph read its own run through `AsyncGeneratorWithSetup`, an object for streams that sets the context again for each read. Without a signal to stop the run, `invoke` now reads all of the run itself, in one context. Runs with a signal, `stream` and `streamEvents` go the old way.

**The order between separate runs can change.** 4 of 4,000 random runs gave their events in another order, all four with `batch`, which starts several runs side by side: a run takes fewer promise steps now, so they interleave in another way. Results are the same in all of them, and no run without `batch` differs. Nothing else differs in Node: 2,500 random graphs with and without a checkpointer, 1,500 runs of agents, 4,000 runs with messages of many forms, 60,000 random settings, 1,500 conversations through the wrapper.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.72, 0.72 ms | **0.71, 0.71 ms** |
| The same, mean of the rounds | 0.720, 0.719 ms | 0.710, 0.712 ms |
| Allocated per answer | 564 KB | 560 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.18 ms | 0.185 ms |
| HTTP, 1 user, median of 3 | 516 answers/s | 515 answers/s |
| HTTP, 10 users, median of 3 | 1,363 answers/s | 1,388 answers/s |
| HTTP, 50 users, median of 3 | 1,179 answers/s | 1,207 answers/s |
| Node with all patches, median of 4 | 0.18 ms | 0.19 ms |

The gain is small and shows only in the twenty rounds: with four threads, over HTTP and in Node the difference is within the noise. Against Node with LangChain as published (`run.sh`, three runs): 0.69–0.70 ms against 0.58–0.59 ms, about 1.2 times.

### No bookkeeping for checkpoints that nobody saves

- Without a checkpointer, `_putCheckpoint` only gives the step its new id. The id stays because nodes can read it (`executionInfo.checkpointId`). The work on versions and counters was for saving.
- `channelsFromCheckpoint` returns at once for a new checkpoint without a saver: there is nothing to replay.
- `messagesStateReducer` takes the first messages of a state as they are when they are whole and each has its own id.
- `candidateNodes` does not sort a single node, `_scratchpad` makes no copy of an empty list, and the check for message ids is a loop, not a callback.

In the benchmark all of these apply in every call. Compared in Node: 4,000 graphs run by `invoke`, 2,500 random graphs with and without a checkpointer, 1,500 runs of agents, 4,000 runs with messages of many forms, 60,000 random settings, 1,500 conversations through the wrapper.

**One run differed once.** In the first of four comparisons one of the 4,000 graphs, one with a saver, resumed from an older checkpoint. It did not come back in three more comparisons, nor in 1,500 repeats of that graph. The likely cause is a step back of the clock in the container: checkpoint ids hold the time, and the saver takes the highest id as the latest. With the clock set back on purpose the code before this change gives the same wrong result, at the same rate in three of four settings (5, 1,497 and 1,499 of 1,500) and 0 against 108 of 1,500 in the fourth. This weakness is in LangGraph and is not changed here.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.70, 0.70 ms | **0.69, 0.68 ms** |
| The same, mean of the rounds | 0.700, 0.699 ms | 0.689, 0.683 ms |
| Allocated per answer | 560 KB | 545 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.18 ms | 0.175 ms |
| HTTP, 1 user, median of 3 | 526 answers/s | 524 answers/s |
| HTTP, 10 users, median of 3 | 1,416 answers/s | 1,432 answers/s |
| HTTP, 50 users, median of 3 | 1,203 answers/s | 1,193 answers/s |
| Node with all patches, median of 4 | 0.195 ms | 0.19 ms |

With four threads, over HTTP and in Node the difference is within the noise. Against Node with LangChain as published (`run.sh`, three runs): 0.68–0.69 ms against 0.58–0.61 ms, about 1.2 times.

### Tool calls and results straight to the caller

- **Tool calls and results of tools go from C# to the caller of a streamed agent at once.** Both are made in C#. They went to JavaScript, and from there as JSON back to C#, only to be handed over. Text already took the short way. JavaScript still gets them for the conversation.
- **The conversation for the model crosses as text with lengths, not as JSON.** `toPayload` writes it and `MessageText.Read` reads it. Only the tool calls in it are JSON.

**Changed for the caller:** the arguments of a tool call in a streamed message are now as the client of the model gave them. Before, they had been through JavaScript, which writes 17.0 as 17 and rounds whole numbers above 2^53. The tool itself still gets the arguments from JavaScript.

1,500 conversations through the wrapper, with tools side by side, failing models and tools, and callers that stop, give the same messages in the same order in Node, three times. In half of them the host hands over the results of tools itself, as C# now does. Only the internal count of messages that passed through JavaScript differs; C# does not read it.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved). The C# of the baselines was built again from the branch before:

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.70, 0.69 ms | **0.68, 0.67 ms** |
| The same, mean of the rounds | 0.697, 0.695 ms | 0.677, 0.673 ms |
| Allocated per answer | 545 KB | 522 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.18 ms | 0.18 ms |
| HTTP, 1 user, median of 3 | 520 answers/s | 526 answers/s |
| HTTP, 10 users, median of 3 | 1,425 answers/s | 1,467 answers/s |
| HTTP, 50 users, median of 3 | 1,190 answers/s | 1,239 answers/s |
| Node with all patches, median of 4 | 0.185 ms | 0.18 ms |

Against Node with LangChain as published (`run.sh`, three runs): 0.66–0.67 ms against 0.59–0.61 ms, about 1.1 times. **Part of that is less work on the side of .NET:** the Node side of the benchmark still passes the tool call and the result of the tool through JavaScript to its caller, and the .NET side no longer does.

Not done: `raceWithSignal` makes a promise for each step of a node (0.016 ms). It has to stay, because a node that starts tasks of its own must still be stopped when one of them fails.

### The conversation for an agent without JSON

- **The conversation for an agent comes from C# as text with lengths, not as JSON**, as the one for the model already goes. The usual messages are made at once, without the function that guesses what a message is meant to be. Only for a chain that starts with an agent; anything unusual still goes as JSON.
- **The id of a message of the model is a plain random one.** It was a UUID that sorts by time (v7), which costs more to make, and nothing here sorts by it. C# does not get it.
- **Small things:** a stream no longer returns a count that nobody read, and the result of a finished task is queued by the thread that finished it, not by another one.

1,500 conversations through the wrapper, now also with system, tool and empty messages and with special characters in the input, give the same messages in the same order in Node, in two of three runs. In the third, one log of a run whose caller had stopped was shorter: the graph goes on for a moment after that, and the log is cut after 12 ms. Three comparisons ran at once then; it did not happen again without that load.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.67, 0.665 ms | **0.66, 0.66 ms** |
| The same, mean of the rounds | 0.672, 0.666 ms | 0.658, 0.658 ms |
| Allocated per answer | 522 KB | 517 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.17 ms | 0.17 ms |
| HTTP, 1 user, median of 3 | 538 answers/s | 550 answers/s |
| HTTP, 10 users, median of 3 | 1,492 answers/s | 1,528 answers/s |
| HTTP, 50 users, median of 3 | 1,229 answers/s | 1,257 answers/s |
| Node with all patches, median of 4 | 0.19 ms | 0.18 ms |

Against Node with LangChain as published (`run.sh`, three runs): 0.65–0.66 ms against 0.58–0.60 ms, about 1.1 times. **The comparison is fair:** `node.mjs` can now hand the messages to the caller itself, as C# does (`DIRECT=1`), and `run.sh` measures both. Node takes the same time either way (0.59–0.60 ms), so what .NET no longer passes through JavaScript does not explain the numbers.

Not done: fewer wake-ups of other threads by the JavaScript thread (0.012 ms). There are four per answer, two to start the model, one for the result of the tool and one for the end, and all are needed unless the code of the model runs on the JavaScript thread.

### A step with one task

- **A step with one task awaits that task.** The runner of LangGraph is made for several tasks at once: an async generator, a `Promise.race` over all tasks and a barrier that wakes it when a task starts another. A plain agent has one task per step. As soon as the task starts another one, or fails, the original code takes over with the tasks that run.
- **Only for a step of the outermost graph without a timeout or a signal of the caller.** All else goes the original way from the start.
- **The settings of a task are copied once less** before it runs (`_runWithRetry`).

1,200 random programs in which tasks start tasks (functional API, graphs, nested graphs; with retries, failures, interrupts, savers, signals, timeouts and limits) give the same events, chunks, results and states in the same order, twice. 2,723 of their 2,861 steps end up in the original code, 138 do not. The timers of the retries are replaced for this: with real ones, a first try differed in 21 programs, also in some whose steps all went the original way. The comparisons of the rounds before (graphs, agents, wrapper, messages, settings) find no difference, except that separate runs inside a `batch` may interleave differently (2 of 4,000), as since #159.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.66, 0.66 ms | **0.64, 0.64 ms** |
| The same, mean of the rounds | 0.657, 0.660 ms | 0.637, 0.640 ms |
| Allocated per answer | 517 KB | 499 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.17 ms | 0.16 ms |
| HTTP, 1 user, median of 3 | 548 answers/s | 554 answers/s |
| HTTP, 10 users, median of 3 | 1,532 answers/s | 1,569 answers/s |
| HTTP, 50 users, median of 3 | 1,255 answers/s | 1,332 answers/s |
| Node with all patches, median of 4 | 0.18 ms | 0.15 ms |

Against Node with LangChain as published (`run.sh`, three runs): 0.63–0.65 ms against 0.60–0.61 ms, or 0.57–0.59 ms when the Node host hands over the messages itself. That is 1.07 and 1.1 times.

### Writes and routes in one go

- **What a node returned is written, and the next step chosen, in one go.** LangGraph does each of these steps after a node through about seven nested async functions, each raced against the signal, although nothing in them waits. `runNow` of a writer or a branch does it at once and says whether it could.
- **Only when the node is the only task of a step** (as in #163) and no callbacks listen. What may wait, needs validation or is not a plain object or a list of commands goes the original way; so do branches with a function of the user.

- What nodes return: 6,000 random graphs with plain objects, commands, sends, overwrites, wrong values and errors, over five kinds of state (annotations, Zod, `StateSchema`, messages, root), with all kinds of edges and nested graphs: the same chunks, results, errors and warnings in the same order. About 11,000 writes and routes took the new way.
- Tasks that start tasks (1,200 programs), graphs with callbacks, agents, the wrapper, messages and settings: no difference.
- 4,000 cases of `invoke`, `stream`, `resume` and `batch`: 28 differ, all in the order in which separate runs inside a `batch` interleave (2 before this PR). When two runs of a `batch` fail at about the same time, this order decides which error is thrown. In one of three runs of this comparison there was one more difference, which did not come back in two repeats and was not explained; it may be the step of the clock described in #160.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.64, 0.63 ms | **0.60, 0.60 ms** |
| The same, mean of the rounds | 0.641, 0.636 ms | 0.600, 0.603 ms |
| Allocated per answer | 499 KB | 446 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.16 ms | 0.15 ms |
| HTTP, 1 user, median of 3 | 560 answers/s | 575 answers/s |
| HTTP, 10 users, median of 3 | 1,561 answers/s | 1,691 answers/s |
| HTTP, 50 users, median of 3 | 1,294 answers/s | 1,394 answers/s |
| Node with all patches, median of 4 | 0.15 ms | 0.135 ms |

Against Node with LangChain as published (`run.sh`, three runs): 1,655–1,704 answers/s (0.59–0.60 ms) against 1,682–1,743 (0.57–0.59 ms), or 1,695–1,717 (0.58–0.59 ms) when the Node host hands over the messages itself. On average .NET is about 2% behind.

### A plain invoke without a generator

- **`invoke` of a plain run is one function.** LangGraph runs it as a generator whose values `invoke` then collects. `_collect` does the same steps in the same order without the generator. A run inside another one, with a signal, `subgraphs` or a version of events still takes the generator.
- **Nothing waits for values that are already there**, but only where nobody can see the order: not for a stream, a signal, a checkpointer or a run inside another one (`waits` in `pregel/loop.js`).
- **Work without a use is left out:** looking for nodes to stop at when there are none, listing tasks and channels again, telling channels about a finished step that cannot change by it, a frozen runtime for middleware that is not there.

- The first version left out the waiting for streams, signals and checkpointers too. The comparisons found that an aborted run then got further and saved another state, and that the chunks of a stream came in another order. That is why `waits` exists.
- New: 3,000 random graphs whose parallel nodes start graphs themselves, with errors, interrupts, checkpointers and streams: every event in the same order.
- What nodes return (6,000 graphs), graphs with callbacks, agents, the wrapper and settings: no difference. Messages: 2 of 1,500 differ, both in streams, none in the result.
- 4,000 cases of `invoke`, `stream`, `resume` and `batch`: 31 differ, all in the order in which separate runs inside a `batch` interleave. As since #159, this can decide which error of a `batch` is thrown.
- Tasks that start tasks: 2 of 1,200 programs differ, in the order of work that is left over after the run has failed.

Twenty rounds, two copies of each, alternating, pin 2c2bb3b (not moved):

| | Before | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies | 0.60, 0.60 ms | **0.57, 0.57 ms** |
| The same, mean of the rounds | 0.601, 0.604 ms | 0.569, 0.570 ms |
| Allocated per answer | 446 KB | 413 KB |
| Per answer with four JavaScript threads, median of 4 rounds | 0.15 ms | 0.13 ms |
| HTTP, 1 user, median of 3 | 575 answers/s | 580 answers/s |
| HTTP, 10 users, median of 3 | 1,701 answers/s | 1,773 answers/s |
| HTTP, 50 users, median of 3 | 1,409 answers/s | 1,481 answers/s |
| Node with all patches, median of 4 | 0.125 ms | 0.11 ms |

### Settings made once and keys written out: no gain, dropped

Three small patches of LangGraph and LangChain in one build: the settings that LangGraph makes for one run of a node were used without another copy, its keys that are constants (`config[CONFIG_KEY_SEND]`) were written as ordinary properties, which the compiler reads through a cache, and the random part of the ids of its steps was made once. Behaviour was the same in every comparison, among them 1,500 new random graphs whose nodes print the settings they get. The time was too: 0.57, 0.58 ms against 0.57, 0.57 ms in three rounds. The profile shows why: to check that the settings are complete costs what the copy cost, and the other two save about 0.004 ms together.

### One question whether anything traces

For one answer LangChain asked twelve times whether something traces or listens: up to five variables of the environment, each through a function (52 calls for one answer), the run of LangSmith around it, and the hooks. Now one function reads all of it. When there is anything to tell, the normal way is taken. With it: a shorter check for LangGraph's `Command`, and the random part of a checkpoint id is made once for each JavaScript thread instead of for each id. Ids differ by their time and count; the random part is made again when the clock goes back.

| | Before | Now |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, medians | 0.580, 0.580 ms | 0.565, 0.570 ms |
| The same, means | 0.579, 0.582 ms | 0.567, 0.569 ms (2.1% less) |
| Four JavaScript threads, per answer | 0.14 ms | 0.13 ms |
| Allocated per answer | 415 KB | 406 KB |
| HTTP, 1, 10 and 50 users, answers per second | 579, 1,774, 1,485 | 570, 1,792, 1,493: no clear change |
| Node with the same patches, four runs by turns | 0.12 ms | 0.12 ms |

The new check gives the same managers, runs and settings in 20,000 random combinations of environment, surrounding run, hooks and handlers, compared in Node.

### The first step of a graph without a task

A graph starts with a step whose only node writes the input into the state and picks the first real node. LangGraph made a whole task for it: settings, a signal, a runner and a promise, although nothing in it waits. Now the writes of this step are worked out where the task was made, and handed in at once. This is done only when a step has one such node and nobody can see the difference: no callback manager, checkpointer, abort signal, cache, step timeout, debug mode or surrounding graph. Otherwise the normal way is taken.

| | Before | Now |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, medians | 0.560, 0.560 ms | 0.540, 0.540 ms |
| The same, means | 0.562, 0.563 ms | 0.542, 0.541 ms (3.7% less) |
| Four JavaScript threads, per answer | 0.13 ms | 0.13 ms |
| Allocated per answer | 406 KB | 386 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 1,782, 1,540 | 1,838, 1,517: no clear change |
| HTTP, 1 user, means of 8 in changing order | 573 | 582: no clear change |
| Node with the same patches, four runs by turns | 0.11 ms | 0.11 ms |

With 1 user the first three runs were 2.5% slower, always measured after the build before; in changing order this did not come back. Runs, streams, events and nested graphs behave as before. In 4 of 4,000 random `batch` cases separate runs take turns in another order; what each run does is the same.

### Fewer promises

One answer made 174 promises, counted in Node with the hooks of V8. Many waited for something that was there already: a callback manager that does not exist, a model, its tools. Now it is 113:

- **LangGraph:** a step of the loop is an ordinary call when nothing in it can wait, and the only task of a step ends with one promise instead of three.
- **LangChain:** a sequence and the nodes of an agent wait only for what takes time.

This is done only for the only task of a step, without callbacks. With a checkpointer, an abort signal, a store or a cache the loop takes its normal way.

| | Before | Now |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.557, 0.550 ms | 0.546, 0.544 ms (1.6% less) |
| The same, medians | 0.550, 0.550 ms | 0.545, 0.540 ms |
| Four JavaScript threads, per answer | 0.13 ms | 0.13 ms |
| Allocated per answer | 386 KB | 381 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 1,825, 1,506 | 1,905, 1,578 |
| HTTP, 1 user, means of 6 in changing order | 567 | 575: no clear change |
| Node with the same patches, four runs by turns, medians | 0.115 ms | 0.11 ms |

A third fewer promises for 1.6%: a promise costs about 0.15 µs, so they are not what makes the compiled code slower than Node. LangGraph's part alone gave about 1% in three rounds.

Compared with the build before: 1,500 random agents with middleware, formats for the answer, bound models and surrounding graphs, and the comparisons of the earlier patches. Only separate runs of one `batch` take turns in another order, in 18 of 4,000 cases.

### Steps without channel versions

After each step LangGraph gives every written channel a new version, and compares the versions with what each node has seen to find the nodes to run. A saved checkpoint, an interrupt and an error handler need that. Without them, and when each node has one trigger, the channels written by the step already say which nodes run. Such graphs now skip the versions, the checks for interrupts and the walk over all channels. All other graphs take the normal way.

| | Before | Now |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.533, 0.531 ms | 0.521, 0.521 ms (2.0% less) |
| The same, medians | 0.53, 0.53 ms | 0.52, 0.52 ms |
| Four JavaScript threads, per answer | 0.12 ms | 0.12 ms |
| Allocated per answer | 381 KB | 374 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 1,893, 1,559 | 1,880, 1,593: no clear change |
| HTTP, 1 user, means of 6 in changing order | 582 | 592: faster in 5 of 6 pairs |
| Node with the same patches, four runs by turns, medians | 0.11 ms | 0.10 ms |

Compared with the build before: 6,000 random graphs, and the comparisons of the earlier patches, `batch` included. No differences in the final runs. One of the 6,000 graphs ran its steps in another order the first time, but not when repeated; the build before differs from itself in 20.

### A node with one copy of its settings

On the way to a node its settings were copied about five times: by the retry layer, the sequence around the node, the steps of that sequence and the function itself. A task that is alone in its step, with nothing listening and no retry policy, now goes from the retry layer straight to the node with one copy. All other tasks take the normal way.

| | Before | Now |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.519, 0.519 ms | 0.501, 0.502 ms (3.4% less) |
| The same, medians | 0.52, 0.52 ms | 0.50, 0.50 ms |
| Four JavaScript threads, per answer, four runs | 0.12 ms | 0.11 to 0.12 ms |
| Allocated per answer | 374 KB | 352 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 1,938, 1,627 | 2,064, 1,731 (about 6% more) |
| HTTP, 1 user, means of 6 in changing order | 587 | 593: no clear change |
| Node with the same patches, four runs by turns, medians | 0.10 ms | 0.09 ms |

Compared with the build before: the comparisons of the earlier patches, and 5,000 random graphs whose nodes change their settings, start tasks, fail and retry. A few random graphs ended differently or ran in another order, about as many as when the build before is compared with itself. Five of them, repeated 40 times on each build, had the same outcomes about equally often, so this is timing.

### The bookkeeping of a step in one go: no gain, dropped

The checks whether a task is whole, the writes of a task and the end of a step in the runner were written as fewer, larger functions. Results were the same in every comparison, but so was the time: 0.503 and 0.502 ms in a screen of three rounds. The twenty rounds were not run. It was the third change that only rewrites synchronous bookkeeping, and none of the three gained anything; leaving out whole steps or layers does.

### Functions called directly (item 139)

Each call of a compiled function went through its JavaScript function object: read the export, note the call, call a delegate. A call of a plain function that is declared at the top level of a module now goes straight to its .NET method. Calls keep the old way wherever a program could tell the difference; [item 139](tsclr-fixes.md) lists the conditions.

| | Pin 2c2bb3b | Pin 7175a41 |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.500, 0.505 ms | 0.484, 0.487 ms (3.4% less) |
| The same, medians | 0.50, 0.50 ms | 0.48, 0.49 ms |
| Four JavaScript threads, per answer, four runs | 0.11 to 0.12 ms | 0.11 ms |
| HTTP, 10 and 50 users, answers per second, means of 3 | 2,049, 1,685 | 2,135, 1,767 (4 to 5% more) |
| HTTP, 1 user, means of 6 in changing order | 600 | 603: no clear change |

An answer allocates as much as before, 352 KB. Only .NET gains: Node does not use the compiler. The compiler suite passes (1,113 tests), and the conformance packages give the same results as before.

### A new run starts at once

Before the first step, `invoke` looked for a saved checkpoint, copied an empty one, merged the settings key by key and waited in between, also when nothing can be saved. Now three parts of this are done in one go:

- **The start of the run:** when there is no checkpointer, store or abort signal, the run is not inside another one and no checkpoint is named, the loop starts from an empty checkpoint directly.
- **The first step:** an ordinary input with nothing to resume, replay or apply before it is written straight away.
- **The settings:** the graph's own and those of the call are merged in one pass when neither has callbacks and no run is around them. The metadata for a tracer is no longer made when nothing traces.

Every other run takes the old way.

| | Before (#173) | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.488, 0.488 ms | 0.477, 0.479 ms (2% less) |
| Four JavaScript threads, per answer, means of 4 | 0.110 ms | 0.105 ms |
| Allocated per answer | 352 KB | 341 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 2,141, 1,720 | 2,206, 1,807 (3 to 5% more) |
| HTTP, 1 user, means of 6 in changing order | 578 | 582: no clear change |
| Node with the same patches, answers per second, means of 4 | 10,953 | 11,227 (2.5% more) |

A version without any of the checks, built only to see the ceiling, took 4.1% less time in three rounds; about half of that is left.

### Less needless work in each step

Three things were made anew in every step although little or nothing of them changes:

- **Checkpoint ids:** the same ids as before, put together from parts that are kept. The first part changes only every 0.4 ms, and the end depends on the step alone.
- **Ids of messages:** a channel without messages is left alone, and real messages get a missing id directly, without two lists and a function made for them.
- **Abort signals:** the signal of the run is no longer combined with one that does not exist. This holds only for a model or tool call that runs alone, without callbacks and without middleware around it.

| | Before (#174) | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.480, 0.481 ms | 0.472, 0.472 ms (1.6% less) |
| Four JavaScript threads, per answer, means of 4 | 0.107 ms | 0.105 ms |
| Allocated per answer | 341 KB | 328 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 2,187, 1,774 | 2,231, 1,801 (about 2% more) |
| HTTP, 1 user, means of 6 in changing order | 606 | 602: no clear change |
| Node with the same patches, answers per second, means of 4 | 11,999 | 14,260 (19% more) |

A version without any of the checks, built only to see the ceiling, took 6.4% less time in three rounds. Most of the rest cannot be left out: it also skipped the check of the agent's input, which reports real mistakes, and ids that a node can see.

### The only task of a step in one go

When a step has one task, LangGraph went through five nested async functions before it reached the model or the tool: the runner, the retry, the sequence, the node and its function. One function now does all of it: the settings, the call, the writes and the choice of the next step.

It goes on in the old way when a node starts other tasks or fails, and when a writer or a router has to wait. Errors and retries are handled by the same code as before.

| | Before (#175) | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.468, 0.468 ms | 0.449, 0.453 ms (3.7% less) |
| Four JavaScript threads, per answer, means of 4 | 0.104 ms | 0.099 ms |
| Allocated per answer | 328 KB | 311 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 2,219, 1,788 | 2,342, 1,883 (about 5% more) |
| HTTP, 1 user, means of 6 in changing order | 610 | 617: no clear change |
| Node with the same patches, answers per second, means of 4 | 14,398 | 14,985 (4% more) |

### No hidden first step

LangGraph starts every run with a hidden step, `__start__`, that only passes the input on to the first real nodes: it plans a task, runs it, applies its writes and makes a checkpoint. A plain new run now does the work of that step at once, together with taking in the input. The step numbers, the metadata and the settings that the nodes see, and the step limit, stay the same.

Any other run (for example with a checkpointer, tracing, callbacks, an abort signal or a stream that shows the step) starts in the old way.

| | Before (#176) | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.450, 0.449 ms | 0.426, 0.434 ms (4.2% less) |
| Four JavaScript threads, per answer, means of 4 | 0.098 ms | 0.092 ms |
| Allocated per answer | 311 KB | 296 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 2,340, 1,907 | 2,433, 2,001 (4% and 5% more) |
| HTTP, 1 user, means of 6 in changing order | 626 | 628: no change |
| Node with the same patches, answers per second, means of 4 | 15,085 | 17,134 (14% more) |

### Results straight to the next step

After each step, LangGraph keeps what the task wrote as pending, sorts it by channel, applies it, and then searches all nodes for those to run next. When a plain step had only one task, its writes now go straight to the channels, and the next task is the one that its route chose.

Everything else (several tasks, a second write to the same channel, a run with a checkpointer, tracing, callbacks or an abort signal, a node that fails or starts tasks) goes the old way.

A rough version without the safety checks took 9.7% less time in a short test (3 rounds), so a part of that gain goes to the checks.

| | Before (#177) | After |
| --- | --- | --- |
| Per answer, 20 rounds, two copies, means | 0.442, 0.440 ms | 0.417, 0.417 ms (5.4% less) |
| Four JavaScript threads, per answer, means of 4 | 0.093 ms | 0.086 ms |
| Allocated per answer | 296 KB | 277 KB |
| HTTP, 10 and 50 users, answers per second, means of 3 | 2,352, 1,927 | 2,521, 2,097 (7% and 9% more) |
| HTTP, 1 user, means of 6 in changing order | 625 | 633: no clear change |
| Node with the same patches, answers per second, means of 4 | 16,768 | 17,870 (7% more) |

### Level with Node

| 20 rounds by turns | Answers/s, mean (95%) | Range | Per answer |
| --- | --- | --- | --- |
| .NET | **1,761** (± 14) | 1,683–1,810 | 0.568 ms |
| Node, messages through the wrapper | 1,720 (± 7) | 1,690–1,745 | 0.581 ms |
| Node, messages handed over by the host, as in .NET | 1,726 (± 13) | 1,654–1,783 | 0.580 ms |

The rule was set before the run: level when the mean of .NET is at least that of both ways of Node. `sh spike/agent-cost/alternate.sh` repeats it.

**What this does and does not say.** The wrapper is the same on both sides, and Node has LangChain as published, while .NET has it with the patches of the product build. With the same patches Node takes about 0.11 ms, about five times less than .NET: compiled JavaScript is still slower than V8, it only has less to do. It is one program, an agent with one tool call and 30 tokens, without callbacks or a checkpointer, on one computer; what does not take the short ways gains less. It was measured after the warm-up of 25 s; for the first seconds see [the next section](#a-faster-start-the-tiering-delay).

### A faster start: the tiering delay

Everything above is about a program that has run for 25 s. This is about the first seconds, 10 users at once from the start of the process, eight cores.

LangChain is precompiled (ReadyToRun), its async functions too, so nothing important starts without native code. But that code is slower than what the JIT makes of it once it knows what is hot, and the JIT waits: it starts to count calls only when **no new code has shown up for 100 ms**. An agent keeps running into new code, so it goes on with the slow code for seconds. A setting of the application changes the wait:

```xml
<ItemGroup>
  <RuntimeHostConfigurationOption Include="System.Runtime.TieredCompilation.CallCountingDelayMs" Value="1" />
</ItemGroup>
```

(or `DOTNET_TC_CallCountingDelayMs=1`). `Bielu.LangChain.ApiService` and `spike/agent-cost` set it. The library cannot.

| Mean of the undisturbed runs | First answer | Answers in the first 5 s | in the first 10 s | Answers/s from second 26 to 35 |
| --- | --- | --- | --- | --- |
| Default, 7 runs | 276 ms | 4,165 | 12,672 | 1,728 |
| **1 ms, 6 runs** | 289 ms | **6,408** | **15,066** | 1,742 |
| Node, 2 runs | 386 ms | 6,362 | 14,263 | |
| Node, messages handed over by the host, 3 runs | 385 ms | 6,467 | 14,464 | |

So .NET keeps up with Node (LangChain as published) from the first seconds, not only after the warm-up. Full speed comes after about 4 s instead of 8. Node was measured in another run than the first two rows, on the same day.

The API service over HTTP, 10 users, a model that answers at once, four new processes each, right after the service is up:

| Answers/s | Second 0 to 5 | 5 to 10 | 10 to 15 | 15 to 20 |
| --- | --- | --- | --- | --- |
| Default | 652 | 796 | 1,542 | 1,750 |
| **1 ms** | **1,022** | **1,771** | 1,744 | 1,767 |

**On one processor the default is much worse.** There .NET waits ten times as long, one second. In a container with `--cpus=1`:

| Answers/s, two runs (one of the default) | Second 2 | 5 | 8 | 10 | 20 | 30 | First answer |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Default | 936 | 930 | 842 | 790 | 556 | 603 | 281 ms |
| **1 ms** | 330 | 651 | 1,483 | 1,545 | 1,549 | 1,490 | 285 ms |
| 0 ms (one run) | 327 | 655 | 1,420 | 1,514 | 1,532 | 1,510 | 501 ms |

With the default it had not reached full speed after 40 s. With 1 ms the first 6 s are slower, because the JIT works on the same processor, and it is at full speed after about 8 s.

**Four JavaScript threads** (`THREADS=4`, 40 users, two runs each) share one thread of the JIT: 40,852 instead of 28,883 answers in the first 10 s, and full speed after about 11 s instead of 16. The first 5 s are nearly the same (12,082 and 11,404).

**What it costs.** The JIT does the same work earlier, and it recompiles more methods. With one user at a time and no pause, the first 200 answers (0.4 s) took about 2.0 instead of 1.4 ms each, and the process used 6.6 instead of 4.0 s of processor time in its first 3 s. With 100 ms between the answers there was no clear difference. The clock of these runs is short and there were few of them. An application with much other code should measure its own start.

Tried and not kept:

- **0 ms**: the same as 1 ms on several cores, but the first answer on one processor is 0.2 s later. **10 ms**: the same on several cores, about 3 s slower to full speed on one.
- **`TieredPGO=0` with no delay**: the fastest first two seconds (6,835 answers in 5 s), but 12% slower from then on.
- **One version bubble** (`crossgen2 --inputbubble`) for LangChain and the TsClr runtime, so that precompiled code has the helpers of the runtime inlined: LangChain's DLL grows from 32 to 41 MB, no faster with the delay of 1 ms, and the DLLs could then only be loaded as one set.
- **No precompiled code** (`ReadyToRun=0`): 5,000 answers in the first 5 s, but the first answer after 1.2 s.

- **Optimising after 400 calls instead of 30** (`System.Runtime.TieredCompilation.CallCountThreshold`), measured later on top of the 1 ms. The hottest functions then come first in the queue of the JIT: 6,886 instead of 6,322 answers in the first 5 s (7 and 9 starts), over HTTP 1,218 instead of 1,046 answers/s in that time. But once warm it was 1.3% slower: 1,728 ± 14 instead of 1,751 ± 13 answers/s (ten runs each, seconds 16 to 25), and about 1% over HTTP. A process that lives for less than about half a minute may want it; a service does not.
- **A profile recorded at build time** (`dotnet-pgo`, `crossgen2 --mibc --embed-pgo-data`): no difference while .NET also makes its own profile (6,485 and 6,510 answers in 5 s). With `TieredPGO=0` 18% more answers in the first 5 s, and about 5% slower from then on.

`sh spike/agent-cost/warm-up.sh` repeats the comparison with Node, with `CPUS=1` on one processor.

### The GC: DATAS

The benchmark runs with server GC (`ServerGarbageCollection` in `AgentCost.csproj`). Since .NET 9 server GC adapts to the application (DATAS) and keeps generation 0 small, about 45 MB here: one gen0 collection every 10 answers, and about half of them also collect gen1. Turned off in the application's `runtimeconfig.json` (`"System.GC.DynamicAdaptationMode": 0`, or `<GarbageCollectionAdaptationMode>0</GarbageCollectionAdaptationMode>` in the project), generation 0 is about 160 MB, there is one gen0 collection every 37 answers and no gen1.

Twenty rounds, two copies of each, alternating, item 130:

| | Per answer | Collections per 1,000 answers | Peak working set |
| --- | --- | --- | --- |
| Default (DATAS on) | 4.595, 4.585 ms | 100 gen0, about 50 gen1 | 219 MB |
| DATAS off | 4.50, 4.46 ms | 27 gen0, 0 gen1 | 502 MB |

About 2.5% less time for more than twice the memory: a choice for the application, not something the library sets. Workstation GC is slower (5.1 to 5.3 ms, more than three times as many collections). `System.GC.Gen0Size` in `runtimeconfig.json` is not read; `DOTNET_GCgen0size` is, but only above the size DATAS chose (256 MB: about the same as DATAS off).

### The GC again, without spinning threads

With `UnfairSemaphoreSpinLimit` at 0, two thirds of the time of the other threads is server GC. Both settings below were measured with it. "Workstation" is workstation GC, not concurrent, with a generation 0 of 128 MB (`DOTNET_gcServer=0`, `DOTNET_gcConcurrent=0`, `DOTNET_GCgen0size=0x8000000`; that size can only be set in the environment).

| | Server GC (now) | Workstation | Server GC, DATAS off |
| --- | --- | --- | --- |
| Per answer, 20 rounds, two copies | 3.655, 3.695 ms | 3.395, 3.41 ms | 3.43, 3.43 ms (2 rounds) |
| Peak memory | 218 MB | 303 MB | 439, 461 MB |
| Per answer with four JavaScript threads (2 rounds) | 1.11, 1.11 ms | 1.53, 1.54 ms | 1.06, 1.08 ms, 1.5 GB |

The API service over HTTP with a model that answers at once, each setting against runs of server GC next to it, answers per second:

| | Server GC | Workstation | Server GC | DATAS off |
| --- | --- | --- | --- | --- |
| 10 users | 268, 266 | 272, 274 | 251, 253 | 269, 269 |
| 50 users | 249, 251 | 224, 228 | 242, 239 | 255, 256 |
| Peak memory | 397, 357 MB | 466, 474 MB | 363, 341 MB | 819, 856 MB |

- **Workstation GC is not recommended.** It passes the bar in the benchmark (7% less time), but with four JavaScript threads an answer takes 38% more time, and 50 users get 10% fewer answers. One thread then collects for everybody. It fits only one JavaScript thread with few users.
- **DATAS off** is about 6% faster over HTTP for more than twice the memory. It stays a choice for the application; nothing here sets it.
- The section above says that workstation GC is slower. That is so with its own small generation 0; with 128 MB it is not.

### Memory pages of 2 MB

Measured from outside, with `process_madvise(MADV_COLLAPSE)` on the running benchmark at pin fbc4a23: the speed of the JavaScript thread (instructions per second) 5 s before and 5 s after, six runs, with an untouched copy running next to each on other cores.

| | Mean change of speed | Range | Misses of the first-level data TLB |
| --- | --- | --- | --- |
| Heap on 2 MB pages (about a third of its 2 MB pieces could be moved) | +1.1% | −3.3 to +3.3% | 16 to 21% fewer |
| Untouched copy | −0.3% | −1.0 to +0.6% | the same |

Five of the six runs were faster, so the gain is probably 1 to 2%, but six runs do not prove it. It is a setting of the operating system (`/sys/kernel/mm/transparent_hugepage/enabled`, `madvise` here, `always` on some distributions), not something the library sets. The compiled code could not be moved: the JIT asks for it in pieces that hold no whole 2 MB page.

### Where this round of work ended

`sh spike/agent-cost/run.sh` at pin 0f3dbd6 (item 130), three runs:

| | .NET | Node | |
| --- | --- | --- | --- |
| Pin 3136913, start of this round of work | 5.03 to 5.13 ms | 1.36 to 1.39 ms | about 3.7 times |
| Pin 0f3dbd6, item 130 | 4.83 to 4.95 ms | 1.40 to 1.44 ms | about 3.4 times |

The .NET answer takes about 5% less time; Node, on the same machine, ran about 3% slower than in the first runs, so part of the change in the ratio is not ours. Items 126 to 130 saved 1 to 2% each. The work stopped after five changes in a row that were not faster. What was not tried: code specialised to the types it sees, inlining by the compiler, and direct calls to functions that are known at compile time; the compiler changes tried were item 126, the test of one value for `x === literal` and the cache of writes.

For throughput, several JavaScript threads in one process (`new LangChainRuntime(threads: N)`, [several-threads.md](several-threads.md)) scale where one thread does not.

## What would help more

Not done; each is a larger change. The shares are of the profile after the second round, and limits, not expected gains.

| | What it can save at most |
| --- | --- |
| Objects with a fixed layout: the place of a property is known after a comparison of one pointer. Now each method is looked for in the object first, then in its prototype. Tried in the fourth round: no faster | finding properties, about 15% |
| Arguments of a call without an array. Tried in the fifth round: 7% less memory, no faster | |
| Waking a .NET thread once for several tokens instead of once for each (measured before the second round, in the HTTP service) | about 6% of the time |
| Errors that collect their stack only when it is read; .NET has no setting for it. The errors LangGraph makes for control flow skip it since the fourth round | about 1.4% left, from the stream polyfill's `TypeError`s |

All of them together would still leave it slower than Node. A compiler that specialises code to the types it sees, as Node's does, is the one change that could bring it close.
