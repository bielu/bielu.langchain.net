# Files that replace those of the npm packages

`in-container.sh` copies this folder over `node_modules` before it links the graph, so only the product DLL has these files. The build
report and the conformance tests compile the packages as they are published.

A file here must do what the original does, only faster once compiled. Each says why it is here.

| File | Instead of | Gain |
| --- | --- | --- |
| `@langchain/core/dist/utils/uuid/sha1.js` | SHA-1 in JavaScript | about 9% of an answer of an agent |

Where only a few lines change, [`patch.mjs`](../patch.mjs) changes them in the package's own file. The build stops when it does not find them.

| Patch | What it does | Gain |
| --- | --- | --- |
| `CallbackManager.copy` in `@langchain/core/dist/callbacks/manager.js` | Makes the metadata of the copy once, not again for every key | 2.4% of an answer of an agent |
| `runWithConfig` in `@langchain/core/dist/singletons/async_local_storage/index.js` | Makes no callback manager when tracing is off and no handler is a LangSmith tracer: the manager was only asked for one | 3.5 to 5%, with the next |
| `RunTree` in `langsmith/lib/run_trees.mjs` | Sets its 31 fields to undefined without a descriptor for each | |
| `uuid5` in `@langchain/langgraph-checkpoint/dist/id.js` | Gives the namespace and the text to `node:crypto` as they are, not through arrays of bytes | 2% |
| `fromAsyncGenerator` in `@langchain/core/dist/utils/stream.js` | Does not give an item to the stream it has just closed, which threw | 4%, with the next |
| `readChannel`, `readChannels` and `_procInput` in `@langchain/langgraph/dist/pregel` | Skip an empty channel of untracked values, instead of an exception that is caught | |
| `runWithConfig` again, and the copy of a `RunTree` in `langsmith/lib/run_trees.mjs` | Without a tracer, keeps the settings in a placeholder that becomes a whole `RunTree` only when more of it is used | 5% |
| `RunnableSequence.invoke` in `@langchain/core/dist/runnables/base.js` | Does not describe itself as JSON for the event of its start when every handler ignores such events | 3% |
| `RunnableCallable.invoke` in `@langchain/langgraph/dist/utils.js`, and the marks in `pregel/write.js`, `graph/graph.js` and `graph/state.js` | LangGraph's own steps that use only the send function get the settings as they came, without a copy | 7% |
| `RunnableSequence.invoke` again, and `_localRead` in `@langchain/langgraph/dist/pregel/algo.js` | No callback manager and settings for steps that use only the send function; no throwaway checkpoint to read the state for a branch | 3% |
| `CallbackManager._configureSync` and `addTags`, and `getCallbackManagerForConfig` | No merging of tracers and duplicates with one handler that is no tracer; tracing metadata only for a tracer; no empty tags or metadata | 2.5% |
| `Pregel.invoke` in `@langchain/langgraph/dist/pregel/index.js` | Reads the generator of its own stream directly, without two `ReadableStream`s in between | 3% |
| `uuid6` in `@langchain/langgraph-checkpoint/dist/id.js`, `_applyWrites` in `@langchain/langgraph/dist/pregel/algo.js`, `PregelNode.getNode` in `pregel/read.js` and `messagesStateReducer` in `graph/messages_reducer.js` | Ids of checkpoints written as text at once; no sorting of one task; the sequence of a node and its writers is kept; no maps and sets to add one message | 2% |
| `_outputWrites` and `tick` in `@langchain/langgraph/dist/pregel/loop.js`, `v7` in `@langchain/core/dist/utils/uuid/v7.js` | No events for stream modes that nobody streams; the values of a step collected without an async loop; ids of runs written as text at once | 1% |
| `_localRead` in `@langchain/langgraph/dist/pregel/algo.js` | The state after a node is read from updated copies of the written channels, without the machinery that ends a step | 2.6%, with two changes of our C# |
| `raceWithSignal` in `@langchain/core/dist/utils/signal.js`, `validateStateUpdates` in `@langchain/langgraph/dist/graph/state.js` and `StateSchema.validateInput` in `state/schema.js` | One promise races a node with the abort signal, not five; one written key is checked without a set and `Promise.all`, and a schema that answers at once is not awaited | 4% |
| `getCallbackManagerForConfig` in `@langchain/core/dist/runnables/config.js`, `handleChainStart` and `handleChainEnd` in `callbacks/manager.js` | A plain function, as it never waits; no promises for the start and end of a run when every handler ignores them | 2% |
| `tick` in `@langchain/langgraph/dist/pregel/loop.js`, `_prepareSingleTask` in `pregel/algo.js` | Random task ids, not a SHA-1, in a run without a checkpointer | 3% |
| `withStateMessageIds`, `putWrites` and `_putCheckpoint` in `@langchain/langgraph/dist/pregel/loop.js`, `createCheckpoint` in `channels/base.js`, `maxChannelMapVersion` in `pregel/algo.js` | No search in messages that all have an id; no settings and no time for a checkpointer that is not there; versions that are numbers compared directly | 2.4%, with a change of our facade |
| `stream` and `_streamIterator` in `@langchain/langgraph/dist/pregel/index.js`, `_emitValuesWithCheckpointMeta` in `pregel/loop.js`, `validateInput` in `state/schema.js`, `v7` in `@langchain/core/dist/utils/uuid/v7.js` | `invoke` keeps the last state, nothing goes through a stream; no run of a schema without a rule; the start of a run id is kept for a millisecond | 7% |
| `stream` in `@langchain/langgraph/dist/pregel/index.js`, `candidateNodes` in `pregel/algo.js`, `outputValues` in `pregel/loop.js`; in `@langchain/core/dist`: `isStartRead` in `callbacks/manager.js`, `ensureConfig` in `runnables/config.js`, `text` in `messages/base.js`, `isTracingEnabled` in `utils/callbacks.js` | No signal for `invoke` that nobody can reach; no JSON of a model or tool that no handler reads; plain text returned as it is; complete settings copied at once; lists, not generators | 4% |
| `CollectedValues` in `@langchain/langgraph/dist/pregel/stream.js` and `_streamIterator` in `pregel/index.js`, `putWrites` in `pregel/loop.js`, `storeOf` in `pregel/algo.js`; in `@langchain/core/dist`: `_configureSync` in `callbacks/manager.js`, `copyOwnConfig` in `runnables/config.js` | `invoke` collects its values in a list, not in a stream; no metadata for tracing without a manager; complete settings copied, not made again; no copies of writes without a checkpointer | 5% |
| `readsOnlyState` in `langchain/dist/agents/ReactAgent.js`, and in `@langchain/langgraph/dist`: `Branch` in `graph/graph.js`, `RunnableCallable` in `utils.js`, `takesAsIs` in `state/schema.js`, `serverInfo` in `pregel/index.js`; in `@langchain/core/dist/runnables`: `usesOnlySend` and `_separateRunnableConfigFromCallOptions` in `base.js`, `ensureConfig` in `config.js` | The routers of the agent are called as functions; no empty `serverInfo`, which made each task copy its settings key by key; no check of one update to a field that takes any value | 8% |
| `readsLastMessage` in `langchain/dist/agents/ReactAgent.js`; in `@langchain/langgraph/dist`: `Branch` in `graph/graph.js`, `attachBranch` in `graph/state.js`, `stateWithLastMessage`, `taskSettings`, `_applyWrites` and `maxChannelMapVersion` in `pregel/algo.js`, `getNode` in `pregel/read.js`, `callbacks` in `pregel/index.js` | The routers of the agent get the last message without a merge of all; the settings of a task are made in one step; nodes are kept | 4% |
| `ChannelWrite` in `@langchain/langgraph/dist/pregel/write.js`, `combineAbortSignals` in `pregel/utils/index.js`, `sanitizeUntrackedValuesInSend` in `pregel/algo.js`, `hasDeltaChannels` in `pregel/loop.js`, `emptyChannels` in `channels/base.js`; `uuid6` in `@langchain/langgraph-checkpoint/dist/id.js` | Repeated checks and copies around the writes of a task are left out | 1.5% |
| `copyOfOne` in `@langchain/core/dist/runnables/config.js`; in `@langchain/langgraph/dist`: `withOneMessage` in `graph/messages_reducer.js`, `ensureMessageIds` in `pregel/loop.js`, `branchWriter` in `graph/state.js`, `_applyWrites` in `pregel/algo.js` | One config is copied as a whole, one message is appended without a check of the form of all | 1.6% |
| `stream` and `invoke` in `@langchain/langgraph/dist/pregel/index.js` | `invoke` without a signal reads the run itself, not through an object for streams | 1.3% |
