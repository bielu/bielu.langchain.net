# Build speed

Measured on one machine, 8 December 2026, with the compiler pinned in `build/Dockerfile`.

## The product build (`sh build/build-langchain.sh`)

It prints how long each step takes. With the image cached it took about 35 s in the container when this was written (52 s before the closure fix below). It is 15 s now, see [below](#nothing-is-downloaded-during-a-build):

| Step | Time |
| --- | --- |
| `npm ci` | 3 s |
| Transpile the facade, link the dependency graph | 1 s |
| **Compile to IL** (TsClr), 6.2 million lines of IL | 20 s (was 37 s) |
| **Assemble** the IL (`ilasm`) | 12 s |

`PROFILE=1 sh build/build-langchain.sh` also writes a CPU profile of the compile step to `artifacts/langchain/profile`;
`node build/product/analyze-profile.mjs <file>.cpuprofile` shows the time by area and by function.
Of the 37 s the compile step took, 16.5 s were the closure analysis, and the cause was not a slow walker but a loop:
`analyzeClosures` walked the whole module body once per top-level statement, 174 million expression visits instead of
6 million (fork item 41). With that fixed, the compile of the 788 modules is 18.8 s with identical IL (same hash):
TypeScript parsing and Babel 6.7 s (Babel alone 5.4 s), the type check for diagnostics 5.3 s, emit 4 s, lowering 1.2 s,
closure analysis 1 s. The product build opts out of the type check (`skipTypeDiagnostics`), whose diagnostics it never
read: 2 s saved, because the lowering then pays for the type queries it needs. `TSCLR_TIMING=1` prints this table for
any compile.

What is left is spread over parsing, Babel and emit. Babel could be cached by file hash or run in worker threads, and
emit looks worth profiling next; neither is done.

## Babel results are kept

20 December 2026. The compiler keeps the files Babel has rewritten (`TSCLR_CACHE`, item 102 of the fork), in the Docker volume `bielu-langchain-cache` (7.7 MB).
The key covers the file, the rewriting code and the installed packages, so a change of any of them is a new entry. The IL is the same with and without the cache.

| | Before | Now |
| --- | --- | --- |
| Compile to IL, the files seen before | 22 s | **15 s** |
| Precompile for two platforms, now at the same time | 16 s | **13 s** |
| The whole product build | 54 s | **44 s** |

`docker volume rm bielu-langchain-cache` empties it.

## TypeScript 7.1

20 December 2026 (item 109 of the fork). The compiler and the build scripts use TypeScript 7.1.2 in place of 5.9.3; nothing uses 5.9 any more.
Compile to IL, two runs each on eight cores, without the Babel cache:

| | TypeScript 5.9 | TypeScript 7.1 |
| --- | --- | --- |
| Compile to IL | 11.5 to 12.0 s | **8.9 s** |

With the cache it takes 6 s, and the whole product build 22 to 23 s (25 s before).

The IL differs in two places. A polyfill gets a `"use strict"`, which a module is anyway.
In the rounds of SHA-256 (`js-sha256` in LangChain core), TypeScript 7 does not know that some variables are numbers; the hashes are the same, and hashing 900 characters takes 730 µs instead of 820 µs.
Node needs 10 µs for that: arithmetic on numbers is the slowest thing measured so far.

## Nothing is downloaded during a build

20 December 2026, after the step above. Every build runs in a new container, and until now each one downloaded the npm packages and 434 MB of NuGet
packages again (the IL SDK, the ReadyToRun compiler, the .NET frameworks to precompile for). The image has them now, each in a stage of its own, so
Docker's layer cache keeps them until `package-lock.json` or `build/product/tools/tools.ilproj` changes. If the image was made for another lock file, the
build runs `npm ci` as before. `ilasm` and `crossgen2` are called directly and not through MSBuild.

Average of three builds each, old and new in turn, on eight cores with 8 GB and with the Babel cache:

| Step | Before | Now |
| --- | --- | --- |
| `npm ci` | 2.8 s | **0.1 s** |
| Transpile the facade, link the dependency graph | 1.1 s | 1.1 s |
| Compile to IL | 6.6 s | 6.5 s |
| Assemble (`ilasm`) | 4.8 s | **2.6 s** |
| Precompile for two platforms | 9.8 s | **4.2 s** |
| In total, with the start of the container | 25.7 s | **14.9 s** |

Without MSBuild and without downloads, `ilasm` itself is 2.4 s. Of the 5.6 s saved in precompiling, 4.7 s were downloads and about 1 s MSBuild.

Without the Babel cache, as on a CI runner, up to three worker threads now help the compiler with Babel (the fork, `lower-all.ts`): 1.9 s instead of 3.9 s,
and the whole compile 7.7 s instead of 9.7 s. With the cache there is nothing to rewrite and no thread is started. The table does not include this (item 114).

The image is 2.33 GB instead of 1.96 GB, and making it from nothing takes 28 s instead of 26 s, because the stages are built at the same time (39 s one after another).
A machine that starts with neither image nor Babel cache needs about 46 s for both, instead of about 58 s.

The result is the same: the IL has the same hash, with and without the cache; the disassembled DLL is the same except for the MVID, a random number that `ilasm` writes;
and `crossgen2` called directly gives the same bytes as `dotnet publish`. The build also works with `--network none`.

What did not help, and was not kept:

| Tried | Result |
| --- | --- |
| Emitting the IL on worker threads | 1.3 to 1.5 s with 4 or 7 threads, 1.5 s without: copying the modules to the threads takes as long as it saves. Counters for labels and functions run through all modules, so the IL would change too |
| Asking for the types in four processes | at best 1 s less: the slowest quarter takes 0.65 s instead of 1.8 s for all, but each process has to start and load the program (0.35 s). Not built |
| Lowering and closure analysis on worker threads | 1 s in total, and they need the syntax trees, which belong to one thread. Not built |
| More threads for Babel | 2 threads 2.1 s, 4 threads 1.3 s, 6 and 8 threads the same |
| Less text for `ilasm` | without indentation, comments and empty lines the file is 10% smaller, and `ilasm` 0.06 s faster |
| `ilasm` without `-optimize` | the same time, and a DLL of 9.8 instead of 8.7 MB |
| `crossgen2` with `--parallelism` 4 or 6, the server garbage collector, a larger heap | 3.8 to 4.4 s, against 3.9 s by default |
| `npm ci` with a warm cache | 2.3 to 2.5 s instead of 2.4 to 2.9 s: it is the unpacking |
| Finding what the compiler left out with a faster search in the IL | 0.2 s |

## Async calls

20 December 2026. Async functions are still rewritten by Babel, but the part that runs them is now C# and not Babel's compiled JavaScript (item 103 of the fork).
Measured in a container while other work ran, so these are rough:

| | Before | Now | Node |
| --- | --- | --- | --- |
| One async call | 19.6 µs | **4.1 µs** | 0.04 µs |
| A loop with two nested async calls, per iteration | 49 µs | **9 to 12 µs** | 0.1 µs |
| IL of the whole library | 477 MB | **410 MB** | |
| Methods in it | 36,132 | **30,618** | |

### .NET suspends them itself

20 December 2026, later. The bodies of async functions and generators are methods that .NET 11 suspends (item 104 of the fork); Babel's state machines are gone.
The same program in Node and compiled, on the same four cores, after warming up, two runs each:

| | Node | C# helper (.NET 11) | Suspended by .NET |
| --- | --- | --- | --- |
| Create a message | 0.2 µs | 1.5 µs | 1.4 µs |
| Format a prompt | 4.3 µs | 84 µs | **34 µs** |
| A chain of three steps | 22 µs | 296 µs | **150 µs** |
| Stream that chain | 50 µs | 778 µs | **484 µs** |
| A graph, 10 steps | 1.3 ms | 16.1 ms | **10.3 ms** |
| IL of this program | | 408 MB | **191 MB** |
| Its DLL, not precompiled | | 21.2 MB | **10.9 MB** |

So the compiled library was 7 to 10 times slower than Node. What was left was mostly the cost of making functions and objects and of calls.

The library itself: 11.0 MB instead of 21.3 MB, precompiled 39 MB (Windows) and 42 MB (Linux) instead of 62 and 66 MB.
The first call on Windows ends 352 to 372 ms after the start of the process, not counting the first run of a new build.

## Functions, objects and calls

20 December 2026, after the step above (item 107 of the fork). The same program, the median of three runs on a quiet machine:

| | Node | Before | After | After / Node |
| --- | --- | --- | --- | --- |
| Create a message | 0.2 µs | 1.4 µs | **1.1 µs** | 5 |
| Format a prompt | 4.0 µs | 31 µs | **23 µs** | 6 |
| A chain of three steps | 22 µs | 139 µs | **101 µs** | 5 |
| Stream that chain | 44 µs | 459 µs | **239 µs** | 5 |
| A graph, 10 steps | 1.2 ms | 9.7 ms | **6.7 ms** | 6 |
| IL of this program | | 191 MB | **140 MB** | |

The library: 8.7 MB instead of 11.0 MB, precompiled 31 MB (Windows) and 33 MB (Linux) instead of 39 and 42 MB.

## Native code per platform

20 December 2026. The build also precompiles the DLL (ReadyToRun) for `win-x64` and `linux-x64`, into `artifacts/langchain/runtimes/<platform>/`.
The library includes them all and loads the one of the platform it runs on. Anywhere else (Arm, macOS, Alpine) it loads the ordinary DLL.

Time from the start of the process to the end of the first call (`spike/startup`, average of four runs):

| | Ordinary DLL | Precompiled |
| --- | --- | --- |
| Windows | 1,308 ms | **586 ms** |
| Linux (container) | 1,194 ms | **543 ms** |
| Size | 24.9 MB | 72.1 MB (Windows), 77.6 MB (Linux) |

Later calls take the same time with both. The build takes 13 s more for the two platforms.
`PLATFORMS="linux-x64" sh build/build-langchain.sh` precompiles for one platform only, `PLATFORMS=""` for none.
A DLL of another platform does not load (`BadImageFormatException`), so `CompiledAssembly` never offers one.

### The JavaScript runtime too

`TsClr.Runtime.dll` is precompiled in the same way. Time to the end of the first call, average of six runs on four cores:

| | Only the main DLL precompiled | Both precompiled |
| --- | --- | --- |
| Windows | 535 ms | **480 ms** |
| Linux (container) | 579 ms | **470 ms** |
| Alpine (ordinary DLLs, not precompiled) | 1,342 ms | 1,367 ms (within the noise) |

The precompiled copy is 1.1 MB instead of 0.3 MB. After 15,000 calls a call takes the same time with both. Before that, around
call 2,000, a call on Linux took about 0.04 ms longer with the precompiled runtime (0.52 and 0.56 ms).

The C# library names types of this DLL, so .NET would load it from the program's folder before any of our code could choose.
Three things prevent that:

- The reference has `Private="false"`, and the ordinary copy goes to `runtimes/any/`. So the DLL is not in the program's folder
  and not in its `deps.json`, and .NET cannot find it by itself.
- .NET then raises `AssemblyLoadContext.Default.Resolving`. `RuntimeAssemblyResolver` answers with the copy for the platform, or the ordinary one.
- It registers in a module initializer, which runs before any other code of the library.

If a copy is in the program's folder and `deps.json` anyway, .NET uses that one: slower to start, but it works. `deps.json` cannot do the choice itself:
the SDK writes entries per platform only for NuGet packages, and this library is not one.

Checked with a project reference: `dotnet publish` without `-r`, with `-r` and self-contained, built on Windows and run on Linux and Alpine, built on Linux and run on Windows.
A program published as a single file does not work, and did not before: the DLLs loaded by path are not on disk there.
A project that itself names types of `TsClr.Runtime` needs its own reference, also with `Private="false"`.
No type of the library may have a field or a captured variable of the struct `JSValue`: a program that lists the types of its assemblies would fail, because that does not run the module initializer. A test checks this.

## .NET 11

20 December 2026. Everything targets .NET 11 now. The DLLs must be precompiled for the version that runs them: .NET 11 ignores native code made for .NET 10.
On Windows the first call ends 356 to 388 ms after the start of the process, not counting the first run of a new build. Before, with the larger code and .NET 10, it was 480 ms; the two were not measured side by side.

## The image

Moving the compiler pin rebuilt the whole image: 82 s, of which 56 s was cloning LangChain.js with its history, which
never changes. LangChain.js now has a layer of its own, and both repositories are fetched at one commit. A pin change
takes 13 s, and a first build 16 s.

## The compiler's test suite (the fork)

Each end-to-end test spent 1.15 s of 1.5 s in `dotnet build` of a tiny IL project (MSBuild start, restore, evaluation),
against 0.2 s compiling and 0.17 s running. The helper now calls the `ilasm` of the IL SDK package directly once an
earlier build has restored it: 0.46 s per test, and the suite of 842 tests takes 248 s instead of 732 s with the same
results. `TSCLR_TIMING=1` prints the time of each phase of each test; `TSCLR_MSBUILD=1` keeps the old path.
`spike/run-suite.sh` prints a line per test file as it finishes.

## The compiler's test suite: more workers

The suite ran on 2 workers. The machine has 32 cores but 8 GB for Docker, so memory is the limit, not cores. Measured on 842 tests (2 workers) and on 846 (the others), all passing:

| Workers | Time |
| --- | --- |
| 2 | 248 s |
| 6 | 105 s |
| 8 (the default here) | 87 s |
| 12 | 85 s |

`spike/run-suite.sh` now uses a quarter of the cores (at least 2), or `WORKERS=<n>`.

## The conformance run

`sh build/conformance/batch-run.sh` (94 test files, four assemblies, crash isolation) went from **1,304 s to 394 s** with the same result (646 of 1,177 tests that pass in Node also pass compiled, 54.9%; the Node side varies by a few tests from run to run). The driver prints the time of each step, and the stand-in the time of each test, so the cost could be attributed:

Three runs, the same code under test, only the harness changed:

| Run | Per-test timeout | Node baseline | Compiled tests, shard 2 | Whole run |
| --- | --- | --- | --- | --- |
| 1 | 20 s | one file after another (not timed) | not timed | 1,304 s |
| 2 | 10 s | 8 at a time, 18 s | 445 s | 753 s |
| 3 | 3 s | 8 at a time, 18 s | 142 s | 394 s |

The rest of run 3 is about 234 s: four compiles of the SDK with a shard (21 s each), four assemblies (11 s each), the Node and compiled runs of the other shards.

Run 4 builds and runs two shards at a time (`JOBS=2`, same 8 GB, so each compile gets a 3,500 MB heap): **295 s**, the same 646 of 1,177. The shards are uneven, so more jobs would help little: shard 2 alone is 25 s of compile and assemble plus the 142 s run with the hanging tests, and it is the critical path. Settings: `JOBS` (shards built and run together, default 1), `SHARDS` (assemblies, default 4), `DOCKER_MEMORY` (default 8g) and `MEM_MB` (compile heap budget, divided by `JOBS`, default 7000).

Run 5 (the stream and loop fixes, `JOBS=2`): **280 s**. Run 4 with the first half of those fixes took 1,289 s: two tests now blocked the thread instead of timing out, and the outer limit of 900 s is the only thing that ended them. A compiled run that prints nothing for `IDLE_SEC` seconds (default 20) is now stopped, its last started test recorded as crashed or hung, and the shard run again.

Run 6 (the shadowed-name fix, `JOBS=2`): **200 s**, 660 of 1,177. Tests that time out went from 7 to 3, so less of the run is spent waiting. The product build is 36 s and the compiler suite passes 857 of 857.

Run 7 (class expressions with computed names, `JOBS=2`): **197 s**, 991 of 1,177. About 330 more tests run, because the shard that did not start now does, and the whole run still takes 3 minutes. The compiled tests take 37 s in total.

Run 8 (classes that extend an expression, `JOBS=2`): **201 s**, 1,024 of 1,177. The product build is 38 s and the compiler suite passes 867 of 867.

Shard 2 was slow because 47 tests never finish (streaming through `TransformStream`, `streamEvents`, `RunnableMap` streams) and each waited for the timeout: 10 s, then 3 s. The slowest test that does finish takes 1.8 s, so 3 s is safe. Those 47 are 141 s of the 394 s left; they are compiler or runtime defects (see [conformance](conformance.md)), not something the harness can skip, and fixing them removes the time.

## What is left

Measured on one machine, with the image cached:

| Phase | Time | Avoidable? |
| --- | --- | --- |
| Product build | 15 s (compile 6.5 s, `ilasm` 2.6 s, precompile 4.2 s) | precompiling for one platform only saves 1.4 s; `ilasm` is one thread over one file |
| Compiler suite | 87 s on 8 workers | memory-bound; 12 workers gain 2 s |
| .NET tests | 3 s | no |
| Image rebuild on a pin change | 15 s | no |
| Conformance run | 280 s with `JOBS=2` (394 s with 1) | shard 2 is the critical path (134 s, mostly the 7 tests that still time out and the work of the rest); each shard compiles the SDK once (22 s) |

## Numbers

20 December 2026 (item 111 of the fork). A number is kept in the value itself and no longer as an object on the heap.
Median of five rounds after 1.5 s of warm-up, the better of two runs, on eight cores while other work ran on the others:

| | Before | Now | Node |
| --- | --- | --- | --- |
| Sum of 1,000 numbers | 42 µs | **6.2 µs** | 0.6 µs |
| Cosine of two vectors of 1,000 numbers | 60 µs | **9.5 µs** | 0.6 µs |
| SHA-256 of 900 characters | 767 µs | **291 µs** | 9.5 µs |
| JSON of 1,000 numbers | 88 µs | **83 µs** | 30 µs |
| Create a message | 1.3 µs | 1.2 µs | 0.1 µs |
| Format a prompt | 22 µs | 21 µs | 3.9 µs |
| A chain of three | 101 µs | 97 µs | 22 µs |
| Stream that chain | 227 µs | 222 µs | 38 µs |
| A graph of 10 steps | 7,300 µs | **6,550 µs** | 1,117 µs |

Differences of a few percent are within the noise. Earlier numbers for short loops were taken before .NET had finished optimising them and were too high.
