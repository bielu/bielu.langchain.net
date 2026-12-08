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
Of the 37 s of the compile step: the closure analysis is about 45% (it walks each function body once per pass with a
generic walker), the TypeScript parser and checker about 22%, garbage collection about 9%, the babel passes of
`--lower-async` about 10%, and the emitter about 7%. No single hotspot is worth more than a few seconds.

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
