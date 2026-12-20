# Conformance

The packages' own unit tests (`*.test.ts` beside the sources), run in Node and in the compiled assembly, and compared test by test. The result is in [docs/conformance.md](../../docs/conformance.md).

- `shim.mjs` stands in for `vitest` (`test`, `describe`, `expect` with the common matchers). It prints one line per test: `PASS`, `FAIL`, or `GAP` for something the stand-in does not support. A GAP is a limit of the harness and is never counted for or against the compiler.
- `packages.mjs` lists the packages that can be run: `core` (`@langchain/core`, the default), `langgraph` (`@langchain/langgraph`), `checkpoint` (`@langchain/langgraph-checkpoint`), and `openai`, `anthropic` and `mcp`, whose packages come from [build/providers](../providers/README.md). Choose one with `PACKAGE=`.
- `restore-exports.mjs` adds names that the tests import and the published files leave out back to their `export` lists. No code is added, it happens in the build container only, and Node and the compiled run both use the result.
- `convert.mjs` turns each test file into JavaScript, points `vitest` at the stand-in, and points its relative imports at the same file in the published `dist`, which mirrors `src`. A file whose import has no published file is left out and listed.
- `batch.sh` runs every file alone in Node first; a file that does not run there has no baseline and is left out. The rest are compiled as several assemblies (the IL of the SDK alone is near the largest string Node can hold) and run in both.
- `node-server.mjs` runs a test server that is built with Express (`dummy-http-server.ts` of the MCP adapter) in a Node process, for both sides.
- `compare.mjs` reports how many of the tests that pass in Node also pass compiled.

```sh
sh build/conformance/batch-run.sh                 # all files, with the pinned compiler
PACKAGE=langgraph sh build/conformance/batch-run.sh                # another package
TSCLR=<TsClr checkout> sh build/conformance/batch-run.sh   # with a working copy of the compiler
sh build/conformance/run.sh messages/tests/base_message.test.ts   # one file
sh build/conformance/probe.sh <dir with main.mjs>               # a small program of your own, in both
```

Everything is compiled once. The tests then run in `PARTS` processes (default 4) that share the files between them, `JOBS` of them at a time (default 2). Many tests depend on timing, so leave the machine alone meanwhile.

Other settings (environment variables): `FILES=<regex>` runs only the files that match, `ONLY=2` only that part. `TEST_MS` is the time limit of a test; the default of 30 s is the one in the packages' own vitest configuration. `MEM_MB` is the heap of the compile (default 5500; LangGraph needs about 3,600) and `DOCKER_MEMORY` the memory of the container (default 8g).
