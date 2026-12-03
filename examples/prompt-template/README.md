# PromptTemplate: formatting a LangChain prompt on .NET

[`app.ts`](app.ts) builds a `PromptTemplate` and fills it in. Needs Docker.

```sh
sh examples/prompt-template/run-docker.sh
```

Expected output:

```
start
variables: adjective,topic
formatted: Tell me a short fact about .NET.
```

The 136 compiled modules import five npm packages that are not compiled (`zod`, `p-queue`, `mustache`, `langsmith`, `@cfworker/json-schema`). This path never calls them; using a feature that does will fail.

This is a console program only. The C# wrapper cannot yet call it, because `format` is asynchronous and the wrapper does not run the JavaScript event loop between calls.
