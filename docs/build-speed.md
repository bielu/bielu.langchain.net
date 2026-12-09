# Build speed

Measured on one machine, 8 December 2026, with the compiler pinned in `build/Dockerfile`.

## The product build (`sh build/build-langchain.sh`)

It prints how long each step takes. With the image cached it takes about 35 s in the container (it was 52 s before the closure fix below):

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

`sh build/conformance/batch-run.sh` took **1,304 s** (22 minutes) for 94 test files in four assemblies, once crash isolation was in. Not yet attributed: the driver now prints the time of each of its steps. Two costs are known: 11 tests hung until their 20 s timeout (about 220 s; the timeout is now 10 s), and the 94 per-file Node baseline runs went one after another (now 8 at a time). Both are changes to be measured on the next run.
