// The packages whose own unit tests can run here: where the sources are in the build image, and the published files they mirror.
// setup: files of the test suite that its vitest configuration runs before each test file.
// workspace: packages of the repository that are not on npm, with their source file. Their files are converted like helpers.
// lock: the folder of build/ with the npm packages, when not report.
// fromSource: files whose published form lacks a function that only the tests call. The tests get the whole file from its source;
// it must hold pure functions, since the package goes on with its own copy.
// nodeServers: fixtures that start a server, with the function that makes it. It runs in Node on both sides, see node-server.mjs.
const coreMatchers = "../../../langchain-core/src/testing/setup.ts";
const standardTests = { "@langchain/standard-tests/vitest": "langchainjs/internal/standard-tests/src/vitest.ts" };
export const packages = {
  core: { src: "langchainjs/libs/langchain-core/src", name: "@langchain/core" },
  langgraph: { src: "langgraphjs/libs/langgraph-core/src", name: "@langchain/langgraph", setup: ["tests/setup.node.ts", "tests/matchers/setup.ts"] },
  openai: { src: "langchainjs/libs/providers/langchain-openai/src", name: "@langchain/openai", lock: "providers", workspace: standardTests, setup: [coreMatchers], fromSource: ["utils/output.ts"] },
  anthropic: { src: "langchainjs/libs/providers/langchain-anthropic/src", name: "@langchain/anthropic", lock: "providers", workspace: standardTests, setup: [coreMatchers] },
  mcp: { src: "langchainjs/libs/langchain-mcp-adapters/src", name: "@langchain/mcp-adapters", lock: "providers", nodeServers: { "tests/fixtures/dummy-http-server.ts": "createDummyHttpServer" } },
  checkpoint: { src: "langgraphjs/libs/checkpoint/src", name: "@langchain/langgraph-checkpoint" },
};
