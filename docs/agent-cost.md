# Why an answer of the agent takes longer than in Node

20 December 2026. [agent-load.md](agent-load.md) found that .NET needs about three times as long as Node for one answer of the chat agent.
`sh spike/agent-cost/run.sh` runs **the same JavaScript** in both, without HTTP and without a model client: one tool call, then 30 tokens, ten at once, after 25 s of warm-up.

| | .NET before | .NET now | Node 24 |
| --- | --- | --- | --- |
| Per answer, on the one JavaScript thread | 7.9 ms | 7.3 ms | 1.5 ms |
| Allocated per answer | 6.7 MB | 5.6 MB | |

The difference is five times, not three: the Node service of the load test streams in another way, which costs it more.

## What it is not

- **Settings.** Server or workstation GC, the size of generation 0, PGO, precompiled code, on-stack replacement: none makes it clearly faster. 97% of the samples are in fully optimised code.
- **Waiting.** The JavaScript thread is busy all the time, and the garbage collector stops it for 0.3 ms per answer.
- **Slow memory.** Both run about 1.1 instructions per clock cycle. .NET executes **38 million instructions** per answer, and Node 9 million.

## What it is

One answer makes about 27,000 calls, 47,000 reads of properties and 6,600 writes. The compiler does not know the types, so each of them is a call of a function of the
runtime that looks at what it got. Node's compiler watches the types while the program runs, and replaces most of these by a few instructions, or by none.

| Instructions of .NET | Share | Per answer |
| --- | --- | --- |
| The compiled JavaScript itself | 21% | 7.7 million |
| Finding and reading properties | 18% | 6.8 million |
| Operators and conversions | 12% | 4.3 million |
| Calls: the array of arguments, the state that is saved and put back | 12% | 4.3 million |
| Casts, GC write barriers, copying memory | 10% | 3.6 million |
| Writing, copying and listing properties | 9% | 3.4 million |
| Allocation | 5% | 2.0 million |
| Promises and async | 4% | 1.5 million |
| The rest | 10% | 3.9 million |

The groups are by the name of the method that runs, so they are approximate. There is no single slow place: the first method in the list has 6%.

C# is fast because its compiler knows every type and where each field is. Compiled JavaScript has neither, so it does not become fast by running on .NET.

## Mistakes that were found, and fixed

Together they give the difference between "before" and "now" (items 115 to 117 in [tsclr-fixes.md](tsclr-fixes.md)).

- **The object of `import * as ns` was made again at every use**, with a property for each export. That was 14% of all the memory. It also meant that `ns === ns` was false.
- **The cache for reading properties never worked for built-ins.** It compares names as objects, and `push`, `map`, `Math` and the others had equal strings that were not the same object.
- **Each step of a `for...of` loop over an array, `Map` or `Set`** called `next()` and made a result object, which no program can see.
- `chains.ts` of the facade lacked a `}`. Node refuses that file; TsClr compiled it without a word.

## What would help more

Not done; each is a larger change.

| | What it can save at most |
| --- | --- |
| Objects with a fixed layout: the place of a property is known after a comparison of one pointer, and a property is a value instead of an object of its own | parts of finding, writing, allocation and write barriers: 42% |
| Arguments of a call without an array, and less state to save | part of calls and allocation: 17% |
| Waking a .NET thread once for several tokens instead of once for each | about 6% of the time |
| Errors that collect their stack only when it is read | about 3% of the time |

These are upper limits taken from the table and the profile, not measurements. All of them together would still leave it slower than Node.
