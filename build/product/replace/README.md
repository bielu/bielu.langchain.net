# Files that replace those of the npm packages

`in-container.sh` copies this folder over `node_modules` before it links the graph, so only the product DLL has these files. The build
report and the conformance tests compile the packages as they are published.

A file here must do what the original does, only faster once compiled. Each says why it is here.

| File | Instead of | Gain |
| --- | --- | --- |
| `@langchain/core/dist/utils/uuid/sha1.js` | SHA-1 in JavaScript | about 9% of an answer of an agent |
