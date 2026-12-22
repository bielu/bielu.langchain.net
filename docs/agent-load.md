# An agent under load

20 December 2026, compiler pin 94dd965. The chat agent of `src/Bielu.LangChain.ApiService` (LangChain's `createAgent`, two tools, streamed over HTTP) next to the same
agent in LangChain.js on Node 24 (`spike/agent-load/node-service.mjs`). Each question makes the model call a tool and then answer in 30 tokens.

**Up to 50 users at once, people would not notice a difference.** One process then reaches its limit at about 100 answers per second, where Node reaches 260 or more, because all of
LangChain runs on one thread in both and .NET needs about three times as long for each answer.

## With a model of realistic speed

`sh spike/agent-load/run.sh`: a stand-in model that takes 200 ms to its first token and 15 ms for each next one. An answer takes two calls of the model, so the best possible first token is after 400 ms.

| Users at once | .NET first token (median) | Node | .NET answers/s | Node |
| --- | --- | --- | --- | --- |
| 1 | 410 ms | 409 ms | 1.1 | 1.2 |
| 10 | 410 ms | 407 ms | 11.5 | 11.5 |
| 50 | 416 ms | 407 ms | 55.6 | 56.5 |
| 100 | 670 ms | 424 ms | 83.6 | 103.8 |
| 200 | 1,378 ms | 564 ms | 97.9 | 185.6 |
| 400 | 2,824 ms | 984 ms | 101.8 | 264.2 |

## What LangChain itself costs

The same with a model that answers at once, after 10 seconds of warm-up:

| Users at once | .NET first token (median) | Node | .NET answers/s | Node |
| --- | --- | --- | --- | --- |
| 1 | 8 ms | 3 ms | 89 | 282 |
| 10 | 84 ms | 25 ms | 112 | 393 |
| 50 | 411 ms | 117 ms | 119 | 424 |

In its first ten seconds under load .NET gives 44 answers per second instead of 112, while it optimises the code that runs often.

| | .NET | Node |
| --- | --- | --- |
| Service up | 0.7 to 0.8 s | 0.3 to 0.4 s |
| First answer complete, from the start of the process | 0.9 s | 0.4 s |
| Memory after the first answer | 181 MB | 174 MB |
| Memory after 400 users at once | 711 MB | 673 MB |

## With a real model

The Aspire application (`src/Bielu.LangChain.AppHost`) on .NET 11, with Ollama and `qwen2.5:1.5b` on the processor, asked to add two numbers with the tool; two runs each. Node asked the same Ollama.

| Users at once | .NET first token (median) | Node |
| --- | --- | --- |
| 1 | 813 and 823 ms | 759 and 777 ms |
| 4 | 4,129 and 4,249 ms | 3,955 and 4,031 ms |

Every answer used the tool. With four users they wait for the model, not for LangChain. The three tests that need Ollama (`RealModelTests`) pass, and the chat page loads; it was not used in a browser this time.

## What follows

- For an application with tens of users at once, faster calls would change nothing that people see.
- For a busy server the limit is the one thread: several runtimes in one process matter more than a faster runtime.
  That works now, see [several-threads.md](several-threads.md#in-the-api-service).
- Start-up is under a second, so Native AOT is not urgent.

## How it was measured

The service had cores 0 to 7, and the model and the users cores 8 to 15, in two Docker containers; other work ran on the rest of the machine. Ten seconds per row.
The services differ in their Ollama client: OllamaSharp in .NET, `@langchain/ollama` in Node. The client counts an answer as started at the first message of the model that has text.
The run with Ollama shared its cores with other work.
