// The packages whose own unit tests can run here: where the sources are in the build image, and the published files they mirror.
// setup: files of the test suite that its vitest configuration runs before each test file.
export const packages = {
  core: { src: "langchainjs/libs/langchain-core/src", name: "@langchain/core" },
  langgraph: { src: "langgraphjs/libs/langgraph-core/src", name: "@langchain/langgraph", setup: ["tests/setup.node.ts", "tests/matchers/setup.ts"] },
  checkpoint: { src: "langgraphjs/libs/checkpoint/src", name: "@langchain/langgraph-checkpoint" },
};
