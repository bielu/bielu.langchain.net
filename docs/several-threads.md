# Several JavaScript threads in one process

20 December 2026. JavaScript runs on one thread, so one copy of LangChain uses one core at most. `new LangChainRuntime(threads: 4)` runs four
independent copies in one process and gives each call to the least busy one. The compiler did not change.

## What is static

Static fields that a second runtime would share:

| Where | Fields | What |
|-------|-------:|------|
| Compiled LangChain | 4,533 | module variables (`JSValue`) |
| | 797 | "is initialised" flags, one per module |
| | 797 | source map strings, constant |
| | 76,156 | `$slot_` caches: an index only, and the key is checked on each read, so sharing them is safe |
| `TsClr.Runtime`, `TsClr.Node` | about 12 | the current realm, the module resolver, prototype caches, symbol tables, process events. The event loop and some others are per thread already |

## How it works

Each thread has an `EngineLoadContext` (an `AssemblyLoadContext`) with its own copy of the compiled DLLs and of the small `Bielu.LangChain.Engine`,
so all of these fields exist once per thread. The library and the engine exchange .NET types only: strings, functions and tasks.

.NET uses the precompiled code in a file only for the first copy loaded from a path. Every extra copy from the same path compiled 5,592 methods and took about
600 ms. So `AssemblyCopies` gives each copy its own path: a link on Linux, a copy of the file (32 MB for each extra thread) on Windows without the right to make links.
Then an extra copy compiles 140 methods and takes 120 to 150 ms on Linux, 380 to 410 ms on Windows. A context that can be unloaded (`isCollectible`)
does not use precompiled code at all: 2.6 s.

## Speed of chains and agents alone

Measured with the pin 94dd965, before the optional package for Microsoft.Extensions.AI and items 115 to 117.

Linux container, CPUs 16 to 23 of a Ryzen 9 7950X: **four cores with two threads each**, so eight threads cannot be eight times as fast.
The model is C# code that answers at once, so this is the cost of LangChain alone. An agent call is ten model calls and nine tool calls; it stands in for a ten-step graph,
which the library does not expose. 20 s to warm up, 6 s measured, four calls at a time per thread, mean of two to four runs. `sh spike/several-threads/run.sh`.

| Per second | | 1 | 2 | 4 | 8 |
|---|---|---:|---:|---:|---:|
| Chain | threads, server GC | 5,316 | 11,544 | 24,313 | 31,597 |
| | threads, workstation GC | 5,562 | 11,067 | 19,561 | 26,265 |
| | separate processes | 5,562 | 11,354 | 24,488 | 28,272 (one run) |
| Agent | threads, server GC | 51 | 107 | 167 | 182; 238 after 60 s of warming up (one run) |
| | threads, workstation GC | 52 | 82 | 97 | 78 |
| | separate processes | 52 | 107 | 192 | 272 (one run) |

- Use the server garbage collector, which ASP.NET projects have by default. With the other one, eight threads spend 38% of the time in collections.
- Each copy warms up separately, and .NET has one background thread to compile the hot code of them all. Eight copies need more than 20 s at full load.
- One thread is as fast as the library before this change: 5,683 chains and 52 agents per second, 0.19 ms for a single chain call.
- With several threads a single chain call takes 0.25 to 0.33 ms when nothing else runs, as calls take turns over the copies.

| Threads | 1 | 2 | 4 | 8 |
|---|---:|---:|---:|---:|
| Ready after, workstation GC | 262 ms | 398 ms | 562 ms | 991 ms |
| Memory when ready, workstation GC | 108 MB | 144 MB | 213 MB | 359 MB |
| Memory after the load, server GC | 187 MB | 249 MB | 365 MB | 570 MB |
| Memory after the load, separate processes | 177 MB | 354 MB | 717 MB | 1,427 MB |

The memory of processes is the sum of their working sets, which counts shared pages of .NET once per process.

Other containers ran on other CPUs of the same machine. An Ollama container without a CPU limit disturbed four rows; they were left out and measured again,
except that eight processes have one undisturbed run only.

## In the API service

The load test of [agent-load.md](agent-load.md) with the pin dc8621c, the service on 16 CPUs (8 cores), and a model that takes 200 ms to its first token; one run:
`THREADS=4 KINDS=net SERVICE_CPUS=0-15 USER_CPUS=16-31 WARM_USERS=50 SECONDS_EACH=12 LEVELS=50,100,200,400 sh spike/agent-load/run.sh`.

| Median time to the first token | 1 thread | 2 | 4 | 8 |
|---|---:|---:|---:|---:|
| 50 users at once | 408 ms | 408 ms | 408 ms | 408 ms |
| 100 | 478 ms | 409 ms | 408 ms | 409 ms |
| 200 | 896 ms | 494 ms | 418 ms | 413 ms |
| 400 | 2,073 ms | 1,032 ms | 551 ms | 449 ms |
| Answers per second, 400 users | 147 | 255 | 371 | 407 |
| Answers per second, model that answers at once, 50 users | 157 | 286 | 470 | 382 |
| Memory at the end | 730 MB | 784 MB | 873 MB | 1,219 MB |

With one user at a time more threads are slower (5 ms to the first token with one thread, 15 ms with eight, when the model takes no time), because each copy runs its code less often.
Four threads were the best choice on these 8 cores. The API service takes the number from the setting `LangChain:Threads`; it is 1 unless set.

## Thread-static fields instead

The other way is one copy of the code with `[ThreadStatic]` module variables. With the attribute added to the 5,330 fields in the IL, one thread ran 5,640 instead of 5,670 chains per
second, and 52 instead of 55 agents (three runs each, without precompiled code, ranges overlap). So speed is no reason against it. It would share the compiled code, so extra threads
would warm up with the first. It needs changes to the compiler and to the fields of the runtime listed above, which were not made, so scaling was not measured.

## Limits

- A call is given to a thread when it arrives and stays there. Behind a call that keeps its thread busy, others wait even if another thread becomes free.
- The memory of a disposed runtime is not given back.
- On Windows the copies stay in the temporary folder while the process runs. The next context that needs a copy removes those older than an hour.
- A temporary folder that cannot be written works, with the slow start.
