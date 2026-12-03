# HumanMessage: LangChain.js code running on .NET

[`app.ts`](app.ts) creates a LangChain `HumanMessage`. It is compiled, with the 12 `@langchain/core` files it needs, into a .NET executable. Needs Docker.

```sh
sh examples/human-message/run-docker.sh
```

Expected output:

```
start
type: human
content: hello from .NET
text: hello from .NET
```
