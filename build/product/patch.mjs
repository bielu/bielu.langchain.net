// node patch.mjs <node_modules>: small faster parts in files of the npm packages, for the product DLL only (replace/README.md).
// Each must do what the original does. A part that is not found once stops the build: the package changed, so look at the patch again.
import fs from "node:fs";
import path from "node:path";

const patches = [
  {
    // CallbackManager.copy made both metadata objects again for every key, and filtered both lists of tags for every tag.
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `		for (const tag of this.tags) {
			const inheritable = this.inheritableTags.includes(tag);
			manager.addTags([tag], inheritable);
		}
		for (const key of Object.keys(this.metadata)) {
			const inheritable = Object.keys(this.inheritableMetadata).includes(key);
			manager.addMetadata({ [key]: this.metadata[key] }, inheritable);
		}
		for (const handler of additionalHandlers) {
			if (manager.handlers.filter((h) => h.name === "console_callback_handler").some((h) => h.name === handler.name)) continue;
`,
    to: `		for (const tag of this.tags) {
			const inheritable = this.inheritableTags.includes(tag);
			if (manager.tags.includes(tag)) manager.addTags([tag], inheritable);
			else {
				manager.tags.push(tag);
				if (inheritable) manager.inheritableTags.push(tag);
			}
		}
		const metadataKeys = Object.keys(this.metadata);
		if (metadataKeys.length > 0) {
			const inheritableKeys = Object.keys(this.inheritableMetadata);
			for (const key of metadataKeys) {
				const inheritable = inheritableKeys.includes(key);
				if (key === "__proto__") manager.addMetadata({ [key]: this.metadata[key] }, inheritable);
				else {
					const value = this.metadata[key];
					manager.metadata[key] = value;
					if (inheritable) manager.inheritableMetadata[key] = value;
				}
			}
		}
		for (const handler of additionalHandlers) {
			if (manager.handlers.some((h) => h.name === "console_callback_handler" && h.name === handler.name)) continue;
`,
  },
  {
    // runWithConfig made a whole callback manager for each call, only to ask it for a LangSmith tracer. When tracing is off and none
    // of the handlers is one, there is none to find. Anything unusual (hooks, plain objects as handlers, subclasses) goes the old way.
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `		const callbackManager = CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata);
`,
    to: `		const callbackManager = hasNoTracer(config) ? void 0 : CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata);
`,
  },
  {
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `const LC_CHILD_KEY = Symbol.for("lc:child_config");
`,
    to: `const LC_CHILD_KEY = Symbol.for("lc:child_config");
const isNoTracer = (handler) => typeof handler === "object" && handler !== null && "name" in handler && handler.name !== "langchain_tracer";
function hasNoTracer(config) {
	const callbacks = config?.callbacks;
	if (callbacks) {
		const handlers = Array.isArray(callbacks) ? callbacks : callbacks.constructor === CallbackManager ? callbacks.handlers : void 0;
		if (!Array.isArray(handlers) || !handlers.every(isNoTracer)) return false;
		if (config.tags && !Array.isArray(config.tags)) return false;
	}
	if ((LangChainTracer.getTraceableRunTree()?.tracingEnabled ?? isTracingEnabled()) || _getConfigureHooks().length > 0) return false;
	return true;
}
`,
  },
  {
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `import { CallbackManager } from "../../callbacks/manager.js";
`,
    to: `import { CallbackManager } from "../../callbacks/manager.js";
import { LangChainTracer } from "../../tracers/tracer_langchain.js";
import { isTracingEnabled } from "../../utils/callbacks.js";
import { _getConfigureHooks } from "./context.js";
`,
  },
  {
    // LangGraph names each task with a version 5 UUID: a SHA-1 of a namespace, itself a UUID, and a text. The way there, over arrays
    // of bytes, cost more than the hash. node:crypto takes both as text. Another namespace, or a text with surrogates, goes the old way.
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `function uuid5(name, namespace) {
`,
    to: `const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SURROGATE = /[\\ud800-\\udfff]/;
function uuid5(name, namespace) {
	if (typeof name === "string" && typeof namespace === "string" && UUID.test(namespace) && !SURROGATE.test(name)) {
		const hash = createHash("sha1").update(namespace.replaceAll("-", ""), "hex").update(name).digest("hex");
		const variant = "89ab"[parseInt(hash[16], 16) & 3];
		return \`\${hash.slice(0, 8)}-\${hash.slice(8, 12)}-5\${hash.slice(13, 16)}-\${variant}\${hash.slice(17, 20)}-\${hash.slice(20, 32)}\`;
	}
`,
  },
  {
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `import { v5, v6 } from "@langchain/core/utils/uuid";
`,
    to: `import { v5, v6 } from "@langchain/core/utils/uuid";
import { createHash } from "node:crypto";
`,
  },
  {
    // An exception costs far more in .NET than in Node, so expected ones are avoided. At its end the stream was closed and then still given
    // an item. That always threw, and the stream dropped the error: it is closed by then, as pull only runs when nothing waits in it.
    file: "@langchain/core/dist/utils/stream.js",
    from: `				if (done) controller.close();
				controller.enqueue(value);
`,
    to: `				if (done) {
					controller.close();
					return;
				}
				controller.enqueue(value);
`,
  },
  {
    // LangGraph read empty channels of untracked values (the agent has some), and caught the exception. They are skipped before the read.
    file: "@langchain/langgraph/dist/pregel/io.js",
    from: `function readChannel(channels, chan, catchErrors = true, returnException = false) {
`,
    to: `const MISSING = Symbol.for("langgraph.channel.missing");
/** Whether get() of the channel would throw an EmptyChannelError; only known for untracked values */
function isEmptyUntracked(channels, chan) {
	const channel = channels[chan];
	return channel?.lc_graph_name === "UntrackedValue" && channel._value === MISSING && channel.get === UntrackedValueChannel.prototype.get;
}
function readChannel(channels, chan, catchErrors = true, returnException = false) {
	if (catchErrors && !returnException && isEmptyUntracked(channels, chan)) return null;
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/io.js",
    from: `		for (const k of select) try {
`,
    to: `		for (const k of select) if (skipEmpty && isEmptyUntracked(channels, k)) continue;
		else try {
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/io.js",
    from: `import { isXXH3 } from "../hash.js";
`,
    to: `import { isXXH3 } from "../hash.js";
import { UntrackedValueChannel } from "../channels/untracked_value.js";
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/io.js",
    from: `export { mapCommand, `,
    to: `export { isEmptyUntracked, mapCommand, `,
  },
  {
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		else if (chan in channels) try {
`,
    to: `		else if (isEmptyUntracked(channels, chan)) continue;
		else if (chan in channels) try {
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `import { readChannel, readChannels } from "./io.js";
`,
    to: `import { isEmptyUntracked, readChannel, readChannels } from "./io.js";
`,
  },
  {
    // Without a tracer, runWithConfig still made a whole RunTree for each step: an id, times, addresses from the environment. LangChain reads
    // two of its fields, extra and tracingEnabled. The placeholder has these, and makes the others when one of them is asked for.
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `		else if (!avoidCreatingRootRunTree) runTree = new RunTree({
			name: "<runnable_lambda>",
			tracingEnabled: false
		});
		if (runTree) runTree.extra = {
			...runTree.extra,
			[LC_CHILD_KEY]: config
		};
`,
    to: `		else if (!avoidCreatingRootRunTree) {
			if (!placeholderIsReady) preparePlaceholder();
			runTree = new PlaceholderRunTree(config);
		}
		if (langChainTracer && runTree) runTree.extra = {
			...runTree.extra,
			[LC_CHILD_KEY]: config
		};
`,
  },
  {
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `const isNoTracer = (handler) =>`,
    to: `const FILL = Symbol.for("bielu:fill_run_tree");
const STARTED = Symbol("started");
const newRunTree = (start_time) => new RunTree({
	name: "<runnable_lambda>",
	tracingEnabled: false,
	start_time
});
class PlaceholderRunTree {
	constructor(config) {
		this.extra = {
			metadata: {},
			[LC_CHILD_KEY]: config
		};
		this.tracingEnabled = false;
		this[STARTED] = Date.now();
	}
}
let placeholderIsReady = false;
/** Gives the placeholder the methods of RunTree, and an accessor for each other field that fills in all of them */
function preparePlaceholder() {
	const prototype = PlaceholderRunTree.prototype;
	Object.setPrototypeOf(prototype, RunTree.prototype);
	const field = (value) => ({
		value,
		writable: true,
		enumerable: true,
		configurable: true
	});
	Object.defineProperty(prototype, "constructor", {
		value: RunTree,
		writable: true,
		configurable: true
	});
	Object.defineProperty(prototype, FILL, { value() {
		const started = this[STARTED];
		if (started === void 0) return;
		delete this[STARTED];
		const full = newRunTree(started);
		for (const key of Object.keys(full)) if (!Object.hasOwn(this, key)) Object.defineProperty(this, key, field(full[key]));
	} });
	for (const key of Object.keys(newRunTree(Date.now()))) if (key !== "extra" && key !== "tracingEnabled") Object.defineProperty(prototype, key, {
		configurable: true,
		get() {
			this[FILL]();
			return Object.getOwnPropertyDescriptor(this, key)?.value;
		},
		set(value) {
			this[FILL]();
			Object.defineProperty(this, key, field(value));
		}
	});
	placeholderIsReady = true;
}
const isNoTracer = (handler) =>`,
  },
  {
    // A copy of a RunTree takes over the fields of the object, so the placeholder has to have them
    file: "langsmith/lib/run_trees.mjs",
    from: `        if (isRunTree(originalConfig)) {
            Object.assign(this,`,
    to: `        if (isRunTree(originalConfig)) {
            originalConfig[Symbol.for("bielu:fill_run_tree")]?.();
            Object.assign(this,`,
  },
  {
    // A sequence described itself and all its steps as JSON for the event of its start, also when no handler wants such events
    file: "@langchain/core/dist/runnables/base.js",
    from: `		const runManager = await (await getCallbackManagerForConfig(config))?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), config.runId, void 0, void 0, void 0, config?.runName, void 0, this._runExtra);
`,
    to: `		const callbackManager_ = await getCallbackManagerForConfig(config);
		const isUnread = callbackManager_?.constructor === CallbackManager && callbackManager_.handlers.every((handler) => handler.ignoreChain);
		const runManager = await callbackManager_?.handleChainStart(isUnread ? void 0 : this.toJSON(), _coerceToDict(input, "input"), config.runId, void 0, void 0, void 0, config?.runName, void 0, this._runExtra);
`,
  },
  {
    file: "@langchain/core/dist/runnables/base.js",
    from: `import { ensureConfig, getCallbackManagerForConfig, mergeConfigs, patchConfig, pickRunnableConfigKeys } from "./config.js";
`,
    to: `import { ensureConfig, getCallbackManagerForConfig, mergeConfigs, patchConfig, pickRunnableConfigKeys } from "./config.js";
import { CallbackManager } from "../callbacks/manager.js";
`,
  },
  {
    // LangGraph prepared a full copy of the settings for each of its own small steps, which write to a channel and use nothing but the send function.
    // Such a step gets the settings as they came. Steps that run code of the user keep the full preparation
    file: "@langchain/langgraph/dist/utils.js",
    from: `import { ensureLangGraphConfig } from "./pregel/utils/config.js";
`,
    to: `import { ensureLangGraphConfig } from "./pregel/utils/config.js";
import { CONFIG_KEY_SEND } from "./constants.js";
`,
  },
  {
    file: "@langchain/langgraph/dist/utils.js",
    from: `		this.bindContext = fields.bindContext ?? this.bindContext;
`,
    to: `		this.bindContext = fields.bindContext ?? this.bindContext;
		this.usesOnlySend = fields.usesOnlySend === true;
`,
  },
  {
    file: "@langchain/langgraph/dist/utils.js",
    from: `		let returnValue;
		const config = ensureLangGraphConfig(options);
`,
    to: `		let returnValue;
		if (this.usesOnlySend && !this.trace && !this.bindContext && typeof options?.configurable?.[CONFIG_KEY_SEND] === "function") {
			returnValue = await this.func(input, options);
			if (!this.recurse || !Runnable.isRunnable(returnValue)) return returnValue;
			const mergedConfig = mergeConfigs(this.config, ensureLangGraphConfig(options));
			return await AsyncLocalStorageProviderSingleton.runWithConfig(mergedConfig, async () => returnValue.invoke(input, mergedConfig));
		}
		const config = ensureLangGraphConfig(options);
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `		this.writes = writes;
`,
    to: `		this.writes = writes;
		this.usesOnlySend = this.constructor === ChannelWrite && writes.every((write) => write.mapper === void 0 || write.mapper.usesOnlySend === true);
`,
  },
  {
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `			name: "<branch_run>",
			trace: false,
			bindContext: false,
`,
    to: `			name: "<branch_run>",
			trace: false,
			bindContext: false,
			usesOnlySend: !reader && this.path.usesOnlySend === true,
`,
  },
  {
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `				trace: false,
				recurse: false,
				bindContext: false
`,
    to: `				trace: false,
				recurse: false,
				bindContext: false,
				usesOnlySend: true
`,
  },
  {
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `		bindContext: false,
		name: "<control_branch>"
`,
    to: `		bindContext: false,
		usesOnlySend: true,
		name: "<control_branch>"
`,
  },
  {
    // For a step of LangGraph that uses only the send function (see usesOnlySend above) a sequence made a callback manager and settings of
    // its own, which such a step does not look at. A runnable as the value is run with the settings of the step, so that one gets them
    file: "@langchain/core/dist/runnables/base.js",
    from: `var RunnableSequence = class RunnableSequence extends Runnable {
`,
    to: `const usesOnlySend = (step, config, input) => step.usesOnlySend === true && !step.trace && !step.bindContext && typeof config.configurable?.__pregel_send === "function" && !Runnable.isRunnable(input);
var RunnableSequence = class RunnableSequence extends Runnable {
`,
  },
  {
    file: "@langchain/core/dist/runnables/base.js",
    from: `				const promise = initialSteps[i].invoke(nextStepInput, patchConfig(config, { callbacks: runManager?.getChild(this.omitSequenceTags ? void 0 : \`seq:step:\${i + 1}\`) }));
				nextStepInput = await raceWithSignal(promise, config.signal);
`,
    to: `				const promise = initialSteps[i].invoke(nextStepInput, usesOnlySend(initialSteps[i], config, nextStepInput) ? config : patchConfig(config, { callbacks: runManager?.getChild(this.omitSequenceTags ? void 0 : \`seq:step:\${i + 1}\`) }));
				nextStepInput = await raceWithSignal(promise, config.signal);
`,
  },
  {
    file: "@langchain/core/dist/runnables/base.js",
    from: `			finalOutput = await this.last.invoke(nextStepInput, patchConfig(config, { callbacks: runManager?.getChild(this.omitSequenceTags ? void 0 : \`seq:step:\${this.steps.length}\`) }));
`,
    to: `			finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(this.last, config, nextStepInput) ? config : patchConfig(config, { callbacks: runManager?.getChild(this.omitSequenceTags ? void 0 : \`seq:step:\${this.steps.length}\`) }));
`,
  },
  {
    // The state that a branch reads after the writes of its node was read from a whole checkpoint made for it, with an id, a time and copies of
    // all versions. The channels need only their values from it, and without getNextVersion the versions are not used
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		const newCheckpoint = createCheckpoint(checkpoint, localChannels, -1, { channelsToSnapshot });
		const newChannels = emptyChannels(localChannels, newCheckpoint);
		_applyWrites(copyCheckpoint(newCheckpoint), newChannels, [task], void 0, void 0);
`,
    to: `		let newChannels;
		if (Object.values(localChannels).some(isDeltaChannel)) {
			const newCheckpoint = createCheckpoint(checkpoint, localChannels, -1, { channelsToSnapshot });
			newChannels = emptyChannels(localChannels, newCheckpoint);
			_applyWrites(copyCheckpoint(newCheckpoint), newChannels, [task], void 0, void 0);
		} else {
			const channel_values = {};
			for (const k of Object.keys(localChannels)) try {
				channel_values[k] = localChannels[k].checkpoint();
			} catch (error) {
				if (error.name !== EmptyChannelError.unminifiable_name) throw error;
			}
			newChannels = emptyChannels(localChannels, { channel_values });
			_applyWrites({ channel_versions: {}, versions_seen: {} }, newChannels, [task], void 0, void 0);
		}
`,
  },
  {
    // Each run configures its callback manager. At the end it merges LangSmith tracers and drops handlers that are there twice. With one
    // handler that is no tracer, the same for the run and its children, there is nothing to merge, drop or give tracing metadata
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `		const tracerInheritableMetadata = options?.tracerInheritableMetadata;
`,
    to: `		const onlyHandler = callbackManager?.handlers.length === 1 ? callbackManager.handlers[0] : void 0;
		if (onlyHandler !== void 0 && callbackManager.inheritableHandlers.length === 1 && callbackManager.inheritableHandlers[0] === onlyHandler && !(onlyHandler instanceof LangChainTracer)) return callbackManager;
		const tracerInheritableMetadata = options?.tracingMetadataOf ? options.tracingMetadataOf(options.config) : options?.tracerInheritableMetadata;
`,
  },
  {
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `				callbackManager.addMetadata(inheritableMetadata ?? {});
				callbackManager.addMetadata(localMetadata ?? {}, false);
`,
    to: `				if (inheritableMetadata) callbackManager.addMetadata(inheritableMetadata);
				if (localMetadata) callbackManager.addMetadata(localMetadata, false);
`,
  },
  {
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `	addTags(tags, inherit = true) {
		this.removeTags(tags);
`,
    to: `	addTags(tags, inherit = true) {
		if (tags.length === 0) return;
		this.removeTags(tags);
`,
  },
  {
    // Only a LangSmith tracer reads this metadata, so it is made when there is one
    file: "@langchain/core/dist/runnables/config.js",
    from: `{ tracerInheritableMetadata: config ? _getTracingInheritableMetadataFromConfig(config) : void 0 }`,
    to: `config ? { tracingMetadataOf: _getTracingInheritableMetadataFromConfig, config } : void 0`,
  },
  {
    // invoke of a graph starts its stream and keeps the last value. Two ReadableStreams and the pump between them carried the values from
    // the generator to the loop in invoke, which nobody else sees. It reads the generator itself, with the same settings and signal
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `import { CallbackManager } from "@langchain/core/callbacks/manager";
`,
    to: `import { CallbackManager } from "@langchain/core/callbacks/manager";
import { ensureConfig } from "@langchain/core/runnables";
import { AsyncGeneratorWithSetup } from "@langchain/core/utils/stream";
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `	async stream(input, options) {
		const abortController = new AbortController();
`,
    to: `	async stream(input, options, reader) {
		const abortController = new AbortController();
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const stream = await super.stream(input, config);
`,
    to: `		if (reader === READ_BY_INVOKE) {
			const ownConfig = ensureConfig(config);
			const values = new AsyncGeneratorWithSetup({
				generator: this._streamIterator(input, ownConfig),
				config: ownConfig
			});
			await values.setup;
			return values;
		}
		const stream = await super.stream(input, config);
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const stream = await this.stream(input, config);
		const interruptChunks = [];
`,
    to: `		const stream = await this.stream(input, config, READ_BY_INVOKE);
		const interruptChunks = [];
`,
  },
  {
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `var Pregel = class extends PartialRunnable {
`,
    to: `const READ_BY_INVOKE = Symbol("readByInvoke");
var Pregel = class extends PartialRunnable {
`,
  },
  {
    // LangGraph names each checkpoint with a version 6 UUID: a time, the number of the step and random digits. It was made as the bytes
    // of version 1, put in another order in new bytes, and written as text. This writes the text
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `	lastMsecs = msecs;
	return v6({
`,
    to: `	lastMsecs = msecs;
	if (typeof clockseq === "number") {
		// The arithmetic of v1.js and the layout of version 6: 28 high and 32 low bits of the time, from the highest to the lowest
		const time = msecs + 122192928e5;
		const high = (time / 4294967296 * 1e4 & 0xfffffff).toString(16).padStart(7, "0");
		const low = (((time & 0xfffffff) * 1e4 + lastNsecs) % 4294967296).toString(16).padStart(8, "0");
		const sequence = (((clockseq >>> 8 | 128) & 255) << 8 | clockseq & 255).toString(16);
		return \`\${high}\${low.slice(0, 1)}-\${low.slice(1, 5)}-6\${low.slice(5)}-\${sequence}-\${crypto.randomUUID().slice(24)}\`;
	}
	return v6({
`,
  },
  {
    // Most steps run one task, and one task needs no key to be sorted by
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	const sortKeys = /* @__PURE__ */ new Map();
	for (const task of tasks) sortKeys.set(task, writesSortKey(taskPathStr(task.path)));
	tasks.sort((a, b) => compareWritesSortKeys(sortKeys.get(a), sortKeys.get(b)));
	const onlyChannels`,
    to: `	if (tasks.length !== 1) {
		const sortKeys = /* @__PURE__ */ new Map();
		for (const task of tasks) sortKeys.set(task, writesSortKey(taskPathStr(task.path)));
		tasks.sort((a, b) => compareWritesSortKeys(sortKeys.get(a), sortKeys.get(b)));
	}
	const onlyChannels`,
  },
  {
    // Each task made a new sequence of the same node and writers. The sequence is kept while the node, its writers and its trace policy stay the same.
    // Two writers that were joined into one are a new object each time, so those are made again as before
    file: "@langchain/langgraph/dist/pregel/read.js",
    from: `		else if (writers.length > 0) return new RunnableSequence({
			first: this.bound,
			middle: writers.slice(0, writers.length - 1),
			last: writers[writers.length - 1],
			omitSequenceTags: true,
			tracePolicy: this.tracePolicy
		});
		else return this.bound;`,
    to: `		else if (writers.length > 0) {
			const kept = keptSequences.get(this);
			if (kept !== void 0 && kept.first === this.bound && kept.tracePolicy === this.tracePolicy && kept.writers.length === writers.length && kept.writers.every((writer, i) => writer === writers[i])) return kept.sequence;
			const sequence = new RunnableSequence({
				first: this.bound,
				middle: writers.slice(0, writers.length - 1),
				last: writers[writers.length - 1],
				omitSequenceTags: true,
				tracePolicy: this.tracePolicy
			});
			keptSequences.set(this, {
				first: this.bound,
				tracePolicy: this.tracePolicy,
				writers,
				sequence
			});
			return sequence;
		}
		else return this.bound;`,
  },
  {
    // The sequences of the change above, outside the node so that a node has the same properties as before
    file: "@langchain/langgraph/dist/pregel/read.js",
    from: `var PregelNode = class PregelNode extends RunnableBinding {`,
    to: `const keptSequences = /* @__PURE__ */ new WeakMap();
var PregelNode = class PregelNode extends RunnableBinding {`,
  },
  {
    // One new message, which is the usual case, needs no maps and sets of ids: it replaces the last message with its id, or goes to the end
    file: "@langchain/langgraph/dist/graph/messages_reducer.js",
    from: `	const merged = [...leftMessages];
	const rightIds`,
    to: `	const merged = [...leftMessages];
	if (rightMessages.length === 1 && !RemoveMessage.isInstance(rightMessages[0])) {
		const message = rightMessages[0];
		let index = merged.length - 1;
		while (index >= 0 && merged[index].id !== message.id) index -= 1;
		merged[index < 0 ? merged.length : index] = message;
		return merged;
	}
	const rightIds`,
  },
  {
    // The events with the writes of a task were made for every task, and dropped by _emit when nobody streams them, as in invoke
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `} else if (writes[0][0] !== "__error__") this._emit(gather`,
    to: `} else if (writes[0][0] !== "__error__" && this.stream.modes.has("updates")) this._emit(gather`,
  },
  {
    // The same for the events with the results of a task
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			if (!cached) this._emit(gather`,
    to: `			if (!cached && (this.stream.modes.has("tasks") || this.stream.modes.has("debug"))) this._emit(gather`,
  },
  {
    // The values after a step come from a generator that never waits, so no async loop is needed to collect them
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			const valuesOutput = await gatherIterator(prefixGenerator(mapOutputValues(this.outputKeys, writes, this.channels), "values"));`,
    to: `			const valuesOutput = await gatherIteratorSync(prefixGenerator(mapOutputValues(this.outputKeys, writes, this.channels), "values"));`,
  },
  {
    // Each run gets a version 7 UUID: the time, a counter and random digits. It was made as bytes and then written as text. This writes the text,
    // and asks for random bytes for the counter only when the millisecond is a new one
    file: "@langchain/core/dist/utils/uuid/v7.js",
    from: `		const now = Date.now();
		const rnds = rng();
		updateV7State(_state, now, rnds);
		bytes = v7Bytes(rnds, _state.msecs, _state.seq, buf, offset);
`,
    to: `		const now = Date.now();
		if (!buf) {
			if (_state.msecs === void 0 || now > _state.msecs) updateV7State(_state, now, rng());
			else updateV7State(_state, now);
			const { msecs, seq } = _state;
			const time = msecs.toString(16).padStart(12, "0");
			const random = crypto.randomUUID();
			const middle = "0123456789abcdef"[seq >>> 2 & 15] + "0123456789abcdef"[(seq & 3) << 2 | parseInt(random[24], 16) & 3];
			return \`\${time.slice(0, 8)}-\${time.slice(8)}-\${(28672 | seq >>> 20).toString(16)}-\${(32768 | seq >>> 6 & 16383).toString(16)}-\${middle}\${random.slice(26)}\`;
		}
		const rnds = rng();
		updateV7State(_state, now, rnds);
		bytes = v7Bytes(rnds, _state.msecs, _state.seq, buf, offset);
`,
  },
  {
    // A branch after a node reads the state with the writes of the node. For that, the machinery that ends a step ran over copies of the channels.
    // For the two plain kinds of channel all it does is to update the copy; any other kind, and an update that is refused, goes the full way
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	let values;
	if (fresh && updated.size > 0) {
		const localChannels`,
    to: `	let values;
	if (fresh && updated.size > 0) {
		const written = readWritten(channels, task, select, updated);
		if (written !== void 0) return readChannels(written, select);
		const localChannels`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _localRead(checkpoint, channels, task, select, fresh = false) {`,
    to: `/** The selected channels as they are after the writes of the task, or undefined when that needs the full way */
function readWritten(channels, task, select, updated) {
	const writes = /* @__PURE__ */ new Map();
	for (const [chan, value] of task.writes) {
		if (!updated.has(chan)) continue;
		const values = writes.get(chan);
		if (values !== void 0) values.push(value);
		else {
			const kind = Object.prototype.hasOwnProperty.call(channels, chan) ? channels[chan].lc_graph_name : void 0;
			if (kind !== "BinaryOperatorAggregate" && kind !== "LastValue" || IGNORE.has(chan)) return;
			writes.set(chan, [value]);
		}
	}
	const read = {};
	if (Array.isArray(select)) for (const k of select) read[k] = channels[k];
	try {
		for (const [chan, values] of writes) {
			const channel = channels[chan];
			const copy = channel.fromCheckpoint(channel.isAvailable() ? channel.checkpoint() : void 0);
			copy.update(values);
			read[chan] = copy;
		}
	} catch (error) {
		if (error?.name !== InvalidUpdateError.unminifiable_name) throw error;
		return;
	}
	return read;
}
function _localRead(checkpoint, channels, task, select, fresh = false) {`,
  },
  {
    // Every node and step is raced with the abort signal of the run: an async function, a catch, a race of two promises and a finally around each. One promise does the same.
    // An error or an abort still arrives after as many turns of the queue as before, because which of two errors comes first decides what the callbacks see
    file: "@langchain/core/dist/utils/signal.js",
    from: `async function raceWithSignal(promise, signal) {
	if (signal === void 0) return promise;
	let listener;
	return Promise.race([promise.catch((err) => {
		if (!signal?.aborted) throw err;
		else return;
	}), new Promise((_, reject) => {
		listener = () => {
			reject(getAbortSignalError(signal));
		};
		signal.addEventListener("abort", listener, { once: true });
		if (signal.aborted) reject(getAbortSignalError(signal));
	})]).finally(() => signal.removeEventListener("abort", listener));
}`,
    to: `/** Rejects after that many turns of the queue */
function rejectLater(reject, error, turns) {
	if (turns === 0) reject(error);
	else Promise.resolve().then(() => rejectLater(reject, error, turns - 1));
}
async function raceWithNothing(promise) {
	return promise;
}
function raceWithSignal(promise, signal) {
	if (signal === void 0) return raceWithNothing(promise);
	let aborted = false;
	return new Promise((resolve, reject) => {
		const listener = () => {
			if (aborted) return;
			aborted = true;
			rejectLater(reject, getAbortSignalError(signal), 5);
		};
		signal.addEventListener("abort", listener, { once: true });
		if (signal.aborted) {
			signal.removeEventListener("abort", listener);
			listener();
		}
		promise.then((value) => {
			signal.removeEventListener("abort", listener);
			if (!aborted) resolve(value);
		}, (err) => {
			signal.removeEventListener("abort", listener);
			if (!signal.aborted) rejectLater(reject, err, 5);
			else if (!aborted) resolve(void 0);
		});
	});
}`,
  },
  {
    // A node mostly writes one channel. Then the check of its output needs no set of keys, and no Promise.all over an array of promises
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `				const schemaKeys = new Set(schemaDef.getChannelKeys());
				return Promise.all(`,
    to: `				if (updates.length === 1) {
					const [k, v] = updates[0];
					if (!schemaDef.getChannelKeys().includes(k)) return [[k, v]];
					const parsed = await schemaDef.validateInput({ [k]: v });
					return [[k, Object.prototype.hasOwnProperty.call(parsed, k) ? parsed[k] : v]];
				}
				const schemaKeys = new Set(schemaDef.getChannelKeys());
				return Promise.all(`,
  },
  {
    // Most schemas answer at once, so there is nothing to wait for
    file: "@langchain/langgraph/dist/state/schema.js",
    from: `			if (schema) {
				const validationResult = await schema["~standard"].validate(value);`,
    to: `			if (schema) {
				let validationResult = schema["~standard"].validate(value);
				if (typeof validationResult?.then === "function") validationResult = await validationResult;`,
  },
  {
    // Never waits, and everybody who calls it does, so it needs no promise. To await its value takes the same one turn of the queue
    file: "@langchain/core/dist/runnables/config.js",
    from: `async function getCallbackManagerForConfig(config) {`,
    to: `function getCallbackManagerForConfig(config) {`,
  },
  {
    // When every handler ignores chains, as the one that streams tokens does, the start of a run has nobody to tell
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `		await Promise.all(this.handlers.map((handler) => {
			if (handler.ignoreChain) return;
			if (isBaseTracer(handler)) handler._createRunForChainStart(`,
    to: `		if (this.handlers.some((handler) => !handler.ignoreChain)) await Promise.all(this.handlers.map((handler) => {
			if (handler.ignoreChain) return;
			if (isBaseTracer(handler)) handler._createRunForChainStart(`,
  },
  {
    // The same for the end of a run
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `	async handleChainEnd(output, _runId, _parentRunId, _tags, kwargs) {
		await Promise.all(`,
    to: `	async handleChainEnd(output, _runId, _parentRunId, _tags, kwargs) {
		if (this.handlers.some((handler) => !handler.ignoreChain)) await Promise.all(`,
  },
  {
    // The id of a task is a hash of its place in the graph and the id of the checkpoint, so that a run that is resumed finds its tasks again.
    // Without a checkpointer nothing can be resumed, and the id of the checkpoint is random. Then the loop asks for random ids.
    // Others that prepare tasks, such as getState, do match them by id and do not ask
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			triggerToNodes: this.triggerToNodes,
			updatedChannels: this.updatedChannels
		});`,
    to: `			triggerToNodes: this.triggerToNodes,
			updatedChannels: this.updatedChannels,
			randomTaskIds: !this.checkpointer && !this.config.configurable?.["__pregel_checkpointer"]
		});`,
  },
  {
    // Used by the change above, for the tasks of nodes
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `			const taskId = uuid5(JSON.stringify([
				checkpointNamespace,
				step.toString(),
				name,
				PULL,
				[trigger]
			]), checkpoint.id);`,
    to: `			const taskId = extra.randomTaskIds === true ? randomTaskId() : uuid5(JSON.stringify([
				checkpointNamespace,
				step.toString(),
				name,
				PULL,
				[trigger]
			]), checkpoint.id);`,
  },
  {
    // A random id with the version of a hashed one, 5, so that its form does not change
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _prepareSingleTask(taskPath, `,
    to: `function randomTaskId() {
	const id = crypto.randomUUID();
	return \`\${id.slice(0, 14)}5\${id.slice(15)}\`;
}
function _prepareSingleTask(taskPath, `,
  },
  {
    // And for the tasks that a Send starts, such as the tools of an agent
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		const taskId = uuid5(JSON.stringify([
			checkpointNamespace,
			step.toString(),
			packet.node,
			PUSH,
			index.toString()
		]), checkpoint.id);`,
    to: `		const taskId = extra.randomTaskIds === true ? randomTaskId() : uuid5(JSON.stringify([
			checkpointNamespace,
			step.toString(),
			packet.node,
			PUSH,
			index.toString()
		]), checkpoint.id);`,
  },
  {
    // Each write to a list of messages is searched for messages without an id, through closures and a second list.
    // When all are messages that have one, as mostly, there is nothing to change
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `function withStateMessageIds(value, ids) {
`,
    to: `function hasMessageId(item) {
	return BaseMessage.isInstance(item) && !!item.id;
}
function withStateMessageIds(value, ids) {
	if (Array.isArray(value) ? value.every(hasMessageId) : hasMessageId(value)) return value;
`,
  },
  {
    // These settings are for the checkpointer only
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		const config = patchConfigurable(this.checkpointConfig, {
			[CONFIG_KEY_CHECKPOINT_NS]: this.config.configurable?.checkpoint_ns ?? "",
			[CONFIG_KEY_CHECKPOINT_ID]: this.checkpoint.id
		});
		if (this.durability !== "exit" && this.checkpointer != null) {
`,
    to: `		if (this.durability !== "exit" && this.checkpointer != null) {
			const config = patchConfigurable(this.checkpointConfig, {
				[CONFIG_KEY_CHECKPOINT_NS]: this.config.configurable?.checkpoint_ns ?? "",
				[CONFIG_KEY_CHECKPOINT_ID]: this.checkpoint.id
			});
`,
  },
  {
    // Without a checkpointer nobody sees the time of a checkpoint, so it keeps the first one
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			id: exiting ? this.checkpoint.id : void 0,
`,
    to: `			id: exiting ? this.checkpoint.id : void 0,
			ts: this.checkpointer == null ? this.checkpoint.ts : void 0,
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/channels/base.js",
    from: `		id: options?.id ?? uuid6(step),
		ts: (/* @__PURE__ */ new Date()).toISOString(),`,
    to: `		id: options?.id ?? uuid6(step),
		ts: options?.ts ?? (/* @__PURE__ */ new Date()).toISOString(),`,
  },
  {
    // Versions are mostly numbers. The function for two of them takes any number of versions, as an array that it reduces with a closure
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		if (maxVersion == null) maxVersion = channelVersions[chan];
		else maxVersion = maxChannelVersion(maxVersion, channelVersions[chan]);`,
    to: `		const version = channelVersions[chan];
		if (maxVersion == null) maxVersion = version;
		else if (typeof maxVersion === "number" && typeof version === "number") {
			if (version > maxVersion) maxVersion = version;
		} else maxVersion = maxChannelVersion(maxVersion, version);`,
  },
  {
    // invoke returns the last values of the graph. Those of each step went through a stream before, together with a note on its checkpoint that invoke drops
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `				generator: this._streamIterator(input, ownConfig),
`,
    to: `				generator: this._streamIterator(input, ownConfig, READ_BY_INVOKE),
`,
  },
  {
    // Used by the change above: such a stream keeps the last values, see _emitValuesWithCheckpointMeta
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `	async *_streamIterator(input, options) {
`,
    to: `	async *_streamIterator(input, options, reader) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const stream = new IterableReadableWritableStream({ modes: new Set(streamMode) });
`,
    to: `		const stream = new IterableReadableWritableStream({ modes: new Set(streamMode) });
		if (reader === READ_BY_INVOKE && options.streamMode === "values" && streamModeSingle && streamMode.length === 1 && streamMode[0] === "values" && !streamSubgraphs && !("version" in options)) stream.lastValues = [];
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `					else yield payload;
				}
			}
		} catch (e) {
			await runManager?.handleChainError(loopError);
`,
    to: `					else yield payload;
				}
			}
			if (stream.lastValues?.length === 1) yield stream.lastValues[0];
		} catch (e) {
			await runManager?.handleChainError(loopError);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	_emitValuesWithCheckpointMeta(entries) {
`,
    to: `	_emitValuesWithCheckpointMeta(entries) {
		const { lastValues } = this.stream;
		if (lastValues !== void 0 && entries.every(([mode, payload]) => mode === "values" && !isInterrupted(payload))) {
			if (entries.length > 0) lastValues[0] = entries[entries.length - 1][1];
			return;
		}
`,
  },
  {
    // Schemas without a rule, which accept every value and return it as it is
    file: "@langchain/langgraph/dist/constants.js",
    from: `export { CACHE_NS_WRITES`,
    to: `const ACCEPTS_ALL = /* @__PURE__ */ new WeakSet();
export { ACCEPTS_ALL, CACHE_NS_WRITES`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/state/prebuilt/messages.js",
    from: `import { z } from "zod/v4";
`,
    to: `import { ACCEPTS_ALL } from "../../constants.js";
import { z } from "zod/v4";
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/state/prebuilt/messages.js",
    from: `const messagesInputSchema = z.custom();
`,
    to: `const messagesInputSchema = z.custom();
ACCEPTS_ALL.add(messagesValueSchema).add(messagesInputSchema);
`,
  },
  {
    // Used by the change above. An undefined value is left to the schema, because one has a default
    file: "@langchain/langgraph/dist/state/schema.js",
    from: `			if (schema) {
				let validationResult = schema["~standard"].validate(value);
`,
    to: `			if (schema && !(value !== void 0 && ACCEPTS_ALL.has(schema))) {
				let validationResult = schema["~standard"].validate(value);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/state/schema.js",
    from: `import { OVERWRITE, _getOverwriteValue } from "../constants.js";
`,
    to: `import { ACCEPTS_ALL, OVERWRITE, _getOverwriteValue } from "../constants.js";
`,
  },
  {
    // Used by a change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `_isSend, isCommand, isTaskOutput } from "../constants.js";
`,
    to: `_isSend, isCommand, isInterrupted, isTaskOutput } from "../constants.js";
`,
  },
  {
    // Ids of the same millisecond start with the same text, up to 64 of them
    file: "@langchain/core/dist/utils/uuid/v7.js",
    from: `const _state = {};
`,
    to: `const _state = {};
let startMsecs;
let startSeq;
let start;
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/utils/uuid/v7.js",
    from: `			const time = msecs.toString(16).padStart(12, "0");
			const random = crypto.randomUUID();
			const middle = "0123456789abcdef"[seq >>> 2 & 15] + "0123456789abcdef"[(seq & 3) << 2 | parseInt(random[24], 16) & 3];
			return \`\${time.slice(0, 8)}-\${time.slice(8)}-\${(28672 | seq >>> 20).toString(16)}-\${(32768 | seq >>> 6 & 16383).toString(16)}-\${middle}\${random.slice(26)}\`;
`,
    to: `			if (msecs !== startMsecs || seq >>> 6 !== startSeq) {
				const time = msecs.toString(16).padStart(12, "0");
				start = \`\${time.slice(0, 8)}-\${time.slice(8)}-\${(28672 | seq >>> 20).toString(16)}-\${(32768 | seq >>> 6 & 16383).toString(16)}-\`;
				startMsecs = msecs;
				startSeq = seq >>> 6;
			}
			const random = crypto.randomUUID();
			const digit = random.charCodeAt(24);
			return start + "0123456789abcdef"[seq >>> 2 & 15] + "0123456789abcdef"[(seq & 3) << 2 | digit + (digit >>> 6) & 3] + random.slice(26);
`,
  },
  {
    // Most settings are complete when they come here: one copy, not a list of entries and a closure for each. An undefined value takes the long way, except the run id, which has no default
    file: "@langchain/core/dist/runnables/config.js",
    from: `	if (config) empty = Object.entries(config).reduce(`,
    to: `	if (config && !implicitConfig && isComplete(config)) empty = {
		...empty,
		...config
	};
	else if (config) empty = Object.entries(config).reduce(`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/config.js",
    from: `function ensureConfig(config) {
`,
    to: `function isComplete(config) {
	const values = Object.values(config);
	const first = values.indexOf(void 0);
	return first === -1 || values.indexOf(void 0, first + 1) === -1 && "runId" in config && config.runId === void 0;
}
function ensureConfig(config) {
`,
  },
  {
    // A list, not a generator around another iterator, for the one or two nodes of a step
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function* candidateNodes(checkpoint, processes, extra) {
`,
    to: `function candidateNodes(checkpoint, processes, extra) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		yield* [...triggeredNodes].sort();
		return;
	}
	if ((() => {
		for (const chan in checkpoint.channel_versions) if (checkpoint.channel_versions[chan] !== null) return false;
		return true;
	})()) return;
	for (const name in processes) {
		if (!Object.prototype.hasOwnProperty.call(processes, name)) continue;
		yield name;
	}
`,
    to: `		return [...triggeredNodes].sort();
	}
	if ((() => {
		for (const chan in checkpoint.channel_versions) if (checkpoint.channel_versions[chan] !== null) return false;
		return true;
	})()) return [];
	const names = [];
	for (const name in processes) {
		if (!Object.prototype.hasOwnProperty.call(processes, name)) continue;
		names.push(name);
	}
	return names;
`,
  },
  {
    // At most one value, which went through two generators into a list
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			const valuesOutput = await gatherIteratorSync(prefixGenerator(mapOutputValues(this.outputKeys, writes, this.channels), "values"));
`,
    to: `			const valuesOutput = await outputValues(this.outputKeys, writes, this.channels);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `function hasMessageId(item) {
`,
    to: `function outputValues(outputKeys, writes, channels) {
	const isWritten = Array.isArray(outputKeys) ? writes.some(([chan]) => outputKeys.includes(chan)) : writes.some(([chan]) => chan === outputKeys);
	if (!isWritten) return [];
	return [["values", Array.isArray(outputKeys) ? readChannels(channels, outputKeys) : readChannel(channels, outputKeys)]];
}
function hasMessageId(item) {
`,
  },
  {
    // Used by a change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `mapOutputValues, readChannels } from "./io.js";
`,
    to: `mapOutputValues, readChannel, readChannels } from "./io.js";
`,
  },
  {
    // Asked for each step: no list and no closure for four names
    file: "@langchain/core/dist/utils/callbacks.js",
    from: `	return !![
		"LANGSMITH_TRACING_V2",
		"LANGCHAIN_TRACING_V2",
		"LANGSMITH_TRACING",
		"LANGCHAIN_TRACING"
	].find((envVar) => getEnvironmentVariable(envVar) === "true");
`,
    to: `	return getEnvironmentVariable("LANGSMITH_TRACING_V2") === "true" || getEnvironmentVariable("LANGCHAIN_TRACING_V2") === "true" || getEnvironmentVariable("LANGSMITH_TRACING") === "true" || getEnvironmentVariable("LANGCHAIN_TRACING") === "true";
`,
  },
  {
    // stream has a signal of its own, with which its caller can stop it. invoke gives it to nobody, but each step raced and was combined with it.
    // With a signal in the surrounding run it stays, because it hides that signal from this run
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `	async stream(input, options, reader) {
		const abortController = new AbortController();
		const ambientConfigurable = getConfig()?.configurable;
`,
    to: `	async stream(input, options, reader) {
		const ambient = getConfig();
		const needsNoSignal = reader === READ_BY_INVOKE && this.config?.signal === void 0 && (options?.signal !== void 0 || ambient?.signal === void 0);
		const abortController = needsNoSignal ? void 0 : new AbortController();
		const ambientConfigurable = ambient?.configurable;
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `			signal: combineAbortSignals(options?.signal, abortController.signal).signal
		};
		if (reader === READ_BY_INVOKE) {
`,
    to: `			signal: needsNoSignal ? options?.signal : combineAbortSignals(options?.signal, abortController.signal).signal
		};
		if (reader === READ_BY_INVOKE) {
`,
  },
  {
    // Whether a handler gets what a run starts with. Mostly none does, and then the description of the model, tool or graph need not be made
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `function parseCallbackConfigArg(arg) {
`,
    to: `function isStartRead(manager, ignore, method, other) {
	return manager.constructor !== CallbackManager || manager.handlers.some((handler) => !handler[ignore] && (handler[method] !== void 0 || other !== void 0 && handler[other] !== void 0 || isBaseTracer(handler)));
}
function parseCallbackConfigArg(arg) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `CallbackManagerForToolRun, ensureHandler, manager_exports,`,
    to: `CallbackManagerForToolRun, ensureHandler, isStartRead, manager_exports,`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/language_models/chat_models.js",
    from: `import { CallbackManager } from "../callbacks/manager.js";
`,
    to: `import { CallbackManager, isStartRead } from "../callbacks/manager.js";
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/language_models/chat_models.js",
    from: `				batch_size: 1
			};
			runManagers = await callbackManager_?.handleChatModelStart(this.toJSON(), baseMessages`,
    to: `				batch_size: 1
			};
			runManagers = await callbackManager_?.handleChatModelStart(isStartRead(callbackManager_, "ignoreLLM", "handleChatModelStart", "handleLLMStart") ? this.toJSON() : void 0, baseMessages`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/tools/index.js",
    from: `import { CallbackManager, parseCallbackConfigArg } from "../callbacks/manager.js";
`,
    to: `import { CallbackManager, isStartRead, parseCallbackConfigArg } from "../callbacks/manager.js";
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/tools/index.js",
    from: `await callbackManager_?.handleToolStart(this.toJSON(), callbackInput,`,
    to: `await callbackManager_?.handleToolStart(isStartRead(callbackManager_, "ignoreAgent", "handleToolStart") ? this.toJSON() : void 0, callbackInput,`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `import { CallbackManager } from "../callbacks/manager.js";
`,
    to: `import { CallbackManager, isStartRead } from "../callbacks/manager.js";
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `		const runManager = await (await getCallbackManagerForConfig(config))?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), config.runId,`,
    to: `		const callbackManager_ = await getCallbackManagerForConfig(config);
		const runManager = await callbackManager_?.handleChainStart(isStartRead(callbackManager_, "ignoreChain", "handleChainStart") ? this.toJSON() : void 0, _coerceToDict(input, "input"), config.runId,`,
  },
  {
    // The text of a message with text was made into a block, brought from three formats into one, filtered and put together again
    file: "@langchain/core/dist/messages/base.js",
    from: `	get text() {
`,
    to: `	get text() {
		if (typeof this.content === "string" && !(this.response_metadata && ("output_version" in this.response_metadata || "model_provider" in this.response_metadata))) return this.content;
`,
  },
  {
    // Without a handler, all that follows is for a manager that is not there, but the metadata for tracing was still collected
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `		if (inheritableTags || localTags) {
			if (callbackManager) {
				callbackManager.addTags(inheritableTags ?? []);`,
    to: `		if (callbackManager === void 0) return;
		if (inheritableTags || localTags) {
			if (callbackManager) {
				callbackManager.addTags(inheritableTags ?? []);`,
  },
  {
    // What patchConfig makes of settings that ensureConfig made in the same context: a copy
    file: "@langchain/core/dist/runnables/config.js",
    from: `function pickRunnableConfigKeys(config) {`,
    to: `function copyOwnConfig(config) {
	return {
		tags: config.tags,
		metadata: config.metadata,
		recursionLimit: config.recursionLimit,
		runId: void 0,
		...config
	};
}
function pickRunnableConfigKeys(config) {`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/config.js",
    from: `export { _getTracingInheritableMetadataFromConfig, ensureConfig,`,
    to: `export { _getTracingInheritableMetadataFromConfig, copyOwnConfig, ensureConfig,`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `import { ensureConfig, getCallbackManagerForConfig,`,
    to: `import { copyOwnConfig, ensureConfig, getCallbackManagerForConfig,`,
  },
  {
    // Without callbacks a step gets a copy of the settings, which are complete already
    file: "@langchain/core/dist/runnables/base.js",
    from: `				const promise = initialSteps[i].invoke(nextStepInput, usesOnlySend(initialSteps[i], config, nextStepInput) ? config : patchConfig(config,`,
    to: `				const promise = initialSteps[i].invoke(nextStepInput, usesOnlySend(initialSteps[i], config, nextStepInput) ? config : runManager === void 0 ? copyOwnConfig(config) : patchConfig(config,`,
  },
  {
    // The same for the last step
    file: "@langchain/core/dist/runnables/base.js",
    from: `			finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(this.last, config, nextStepInput) ? config : patchConfig(config,`,
    to: `			finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(this.last, config, nextStepInput) ? config : runManager === void 0 ? copyOwnConfig(config) : patchConfig(config,`,
  },
  {
    // A store that is not there was a setting without a value, and settings with such a one are copied key by key
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `
							tags: proc.tags,
							store: extra.store ?? config.store
`,
    to: `
							tags: proc.tags,
							...storeOf(extra.store ?? config.store)
`,
  },
  {
    // A store that is not there was a setting without a value, and settings with such a one are copied key by key
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `
								tags: proc.tags,
								store: extra.store ?? config.store
`,
    to: `
								tags: proc.tags,
								...storeOf(extra.store ?? config.store)
`,
  },
  {
    // Used by the changes above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _prepareSingleTask(taskPath,`,
    to: `const storeOf = (store) => store === void 0 ? void 0 : { store };
function _prepareSingleTask(taskPath,`,
  },
  {
    // Without a checkpointer nobody takes the writes as pairs: they went through a filter and two copies
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		let writesToSave = writesCopy;
		if (this.hasUntrackedChannels) writesToSave =`,
    to: `		let writesToSave = writesCopy;
		const saves = this.checkpointer != null;
		if (saves && this.hasUntrackedChannels) writesToSave =`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		this.checkpointPendingWrites = this.checkpointPendingWrites.filter((w) => w[0] !== taskId);
		for (const [c, v] of writesToSave) this.checkpointPendingWrites.push([
			taskId,
			c,
			v
		]);`,
    to: `		if (this.checkpointPendingWrites.length > 0) this.checkpointPendingWrites = this.checkpointPendingWrites.filter((w) => w[0] !== taskId);
		for (const [c, v] of writesToSave) {
			const untracked = !saves && this.hasUntrackedChannels;
			if (untracked && this.channels[c]?.lc_graph_name === "UntrackedValue") continue;
			this.checkpointPendingWrites.push([
				taskId,
				c,
				untracked && c === "__pregel_tasks" && _isSend(v) ? sanitizeUntrackedValuesInSend(v, this.channels) : v
			]);
		}`,
  },
  {
    // For invoke, which takes only the last state and the interrupts, when the run is over: a list in place of a ReadableStream
    file: "@langchain/langgraph/dist/pregel/stream.js",
    from: `var IterableReadableWritableStream = class`,
    to: `var CollectedValues = class {
	modes;
	chunks = [];
	lastValues = [];
	closed = false;
	constructor(modes) {
		this.modes = modes;
	}
	push(chunk) {
		if (!this.closed) this.chunks.push(chunk);
	}
	close() {
		this.closed = true;
	}
	error() {
		this.closed = true;
	}
};
var IterableReadableWritableStream = class`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/stream.js",
    from: `export { IterableReadableStreamWithAbortSignal,`,
    to: `export { CollectedValues, IterableReadableStreamWithAbortSignal,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `import { IterableReadableStreamWithAbortSignal,`,
    to: `import { CollectedValues, IterableReadableStreamWithAbortSignal,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const stream = new IterableReadableWritableStream({ modes: new Set(streamMode) });
		if (reader === READ_BY_INVOKE && options.streamMode === "values" && streamModeSingle && streamMode.length === 1 && streamMode[0] === "values" && !streamSubgraphs && !("version" in options)) stream.lastValues = [];`,
    to: `		const collected = reader === READ_BY_INVOKE && options.streamMode === "values" && streamModeSingle && streamMode.length === 1 && streamMode[0] === "values" && !streamSubgraphs && !("version" in options);
		const stream = collected ? new CollectedValues(new Set(streamMode)) : new IterableReadableWritableStream({ modes: new Set(streamMode) });`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `			for await (const chunk of stream) {
				if (chunk === void 0) throw new Error("Data structure error.");`,
    to: `			if (collected) {
				await runLoopPromise;
				if (loopError) throw loopError;
			}
			for await (const chunk of collected ? stream.chunks : stream) {
				if (chunk === void 0) throw new Error("Data structure error.");`,
  },
  {
    // The routers of the agent read only the state: no settings, neither as an argument nor through getConfig. They are marked, so that LangGraph can call them as plain functions
    file: "langchain/dist/agents/ReactAgent.js",
    from: `var ReactAgent = class`,
    to: `const readsOnlyState = (router) => Object.defineProperty(router, Symbol.for("langgraph.readsOnlyState"), { value: true });
var ReactAgent = class`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/ReactAgent.js",
    from: `, this.#createToolsRouter(shouldReturnDirect, exitNode, toolReturnTarget),`,
    to: `, readsOnlyState(this.#createToolsRouter(shouldReturnDirect, exitNode, toolReturnTarget)),`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/ReactAgent.js",
    from: `, this.#createModelRouter(exitNode),`,
    to: `, readsOnlyState(this.#createModelRouter(exitNode)),`,
  },
  {
    // A branch with such a function needs no settings of its own when there are no callbacks
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `			usesOnlySend: !reader && this.path.usesOnlySend === true,`,
    to: `			usesOnlySend: !reader && this.path.usesOnlySend === true,
			readsOnlyState: reader !== void 0 && this.path.constructor === RunnableLambda && this.path.func?.[READS_ONLY_STATE] === true,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `import { Runnable, _coerceToRunnable } from "@langchain/core/runnables";
`,
    to: `import { Runnable, RunnableLambda, _coerceToRunnable } from "@langchain/core/runnables";
const READS_ONLY_STATE = Symbol.for("langgraph.readsOnlyState");
`,
  },
  {
    // The function is called at once. As a runnable it made settings three times and entered a context, for a function that reads neither
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `		let result = await this.path.invoke(reader ? reader(config) : input, config);`,
    to: `		let result = reader !== void 0 && config.callbacks === void 0 && config.signal?.aborted !== true && this.path.constructor === RunnableLambda && this.path.func?.[READS_ONLY_STATE] === true ? this.path.func(reader(config)) : await this.path.invoke(reader ? reader(config) : input, config);`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/utils.js",
    from: `		this.usesOnlySend = fields.usesOnlySend === true;`,
    to: `		this.usesOnlySend = fields.usesOnlySend === true;
		if (fields.readsOnlyState === true) this.readsOnlyState = true;`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/utils.js",
    from: `		if (this.usesOnlySend && !this.trace`,
    to: `		if ((this.usesOnlySend || this.readsOnlyState && options?.callbacks === void 0) && !this.trace`,
  },
  {
    // Such a step takes the settings of the sequence when the run has no callbacks
    file: "@langchain/core/dist/runnables/base.js",
    from: `const usesOnlySend = (step, config, input) => step.usesOnlySend === true && !step.trace`,
    to: `const usesOnlySend = (step, config, input, runManager) => (step.usesOnlySend === true || step.readsOnlyState === true && runManager === void 0) && !step.trace`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `usesOnlySend(initialSteps[i], config, nextStepInput)`,
    to: `usesOnlySend(initialSteps[i], config, nextStepInput, runManager)`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `usesOnlySend(this.last, config, nextStepInput)`,
    to: `usesOnlySend(this.last, config, nextStepInput, runManager)`,
  },
  {
    // Without a value it made every task copy its settings key by key
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		if (config.serverInfo == null) config.serverInfo = _buildServerInfo(config);`,
    to: `		if (config.serverInfo == null) {
			const serverInfo = _buildServerInfo(config);
			if (serverInfo !== void 0 || "serverInfo" in config) config.serverInfo = serverInfo;
		}`,
  },
  {
    // Also with settings of the surrounding run, and without closures
    file: "@langchain/core/dist/runnables/config.js",
    from: `		const { runId, runName, ...rest } = implicitConfig;
		empty = Object.entries(rest).reduce((currentConfig, [key, value]) => {
			if (value !== void 0) currentConfig[key] = value;
			return currentConfig;
		}, empty);`,
    to: `		for (const key of Object.keys(implicitConfig)) {
			if (key === "runId" || key === "runName") continue;
			const value = implicitConfig[key];
			if (value !== void 0) empty[key] = value;
		}`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/config.js",
    from: `	if (config && !implicitConfig && isComplete(config)) empty = {
		...empty,
		...config
	};
	else if (config) empty = Object.entries(config).reduce((currentConfig, [key, value]) => {
		if (value !== void 0) currentConfig[key] = value;
		return currentConfig;
	}, empty);`,
    to: `	if (config && isComplete(config)) empty = {
		...empty,
		...config
	};
	else if (config) for (const key of Object.keys(config)) {
		const value = config[key];
		if (value !== void 0) empty[key] = value;
	}`,
  },
  {
    // The options of a call were copied and then lost ten keys one by one
    file: "@langchain/core/dist/runnables/base.js",
    from: `		const callOptions = { ...options };
		delete callOptions.callbacks;
		delete callOptions.tags;
		delete callOptions.metadata;
		delete callOptions.runName;
		delete callOptions.configurable;
		delete callOptions.recursionLimit;
		delete callOptions.maxConcurrency;
		delete callOptions.runId;
		delete callOptions.timeout;
		delete callOptions.signal;
		return [runnableConfig, callOptions];`,
    to: `		const { callbacks: _callbacks, tags: _tags, metadata: _metadata, runName: _runName, configurable: _configurable, recursionLimit: _recursionLimit, maxConcurrency: _maxConcurrency, runId: _runId, timeout: _timeout, signal: _signal, ...callOptions } = options ?? {};
		return [runnableConfig, callOptions];`,
  },
  {
    // Whether a value goes into a field as it is: the field takes any value
    file: "@langchain/langgraph/dist/state/schema.js",
    from: `	async validateInput(data) {`,
    to: `	takesAsIs(key, value) {
		const fieldDef = this.fields[key];
		return value !== void 0 && ReducedValue.isInstance(fieldDef) && ACCEPTS_ALL.has(fieldDef.inputSchema) && !_getOverwriteValue(value)[0];
	}
	async validateInput(data) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `					if (!schemaDef.getChannelKeys().includes(k)) return [[k, v]];`,
    to: `					if (schemaDef.takesAsIs?.(k, v) || !schemaDef.getChannelKeys().includes(k)) return [[k, v]];`,
  },
  {
    // Of the state these routers read only the last message
    file: "langchain/dist/agents/ReactAgent.js",
    from: `Object.defineProperty(router, Symbol.for("langgraph.readsOnlyState"), { value: true });`,
    to: `Object.defineProperties(router, {
	[Symbol.for("langgraph.readsOnlyState")]: { value: true },
	[Symbol.for("langgraph.readsLastMessage")]: { value: true }
});`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `const READS_ONLY_STATE = Symbol.for("langgraph.readsOnlyState");`,
    to: `const READS_ONLY_STATE = Symbol.for("langgraph.readsOnlyState");
const READS_LAST_MESSAGE = Symbol.for("langgraph.readsLastMessage");`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `this.path.func(reader(config)) : await`,
    to: `this.path.func(reader(config, this.path.func[READS_LAST_MESSAGE] === true ? "lastMessage" : true)) : await`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `(config) => ChannelRead.doRead(config, this.streamChannels ?? this.outputChannels, true)`,
    to: `(config, fresh = true) => ChannelRead.doRead(config, this.streamChannels ?? this.outputChannels, fresh)`,
  },
  {
    // The last message is the one the task wrote, when it is new. All messages were merged for it, and again when the writes were applied
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _localRead(checkpoint, channels, task, select, fresh = false) {
`,
    to: `function stateWithLastMessage(channels, task, select) {
	const channel = channels.messages;
	if (!Array.isArray(select) || !select.includes("messages") || !isBinaryOperatorAggregate(channel) || !isMessagesStateReducer(channel.operator) || !Array.isArray(channel.value)) return;
	let written;
	for (const [chan, value] of task.writes) if (chan === "messages") {
		if (written !== void 0 || !Array.isArray(value) || value.length !== 1) return;
		written = value[0];
	}
	if (!BaseMessage.isInstance(written) || BaseMessageChunk.isInstance(written) || RemoveMessage.isInstance(written) || typeof written.id !== "string") return;
	for (const message of channel.value) if (message.id === written.id) return;
	return { messages: [written] };
}
function _localRead(checkpoint, channels, task, select, fresh = false) {
	if (fresh === "lastMessage") {
		const state = stateWithLastMessage(channels, task, select);
		if (state !== void 0) return state;
	}
`,
  },
  {
    // Used by the change above and the next one
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `import { mergeConfigs, patchConfig } from "@langchain/core/runnables";
`,
    to: `import { mergeConfigs, patchConfig } from "@langchain/core/runnables";
import { BaseMessage, BaseMessageChunk, RemoveMessage } from "@langchain/core/messages";
import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";
import { isBinaryOperatorAggregate } from "../channels/binop.js";
import { isMessagesStateReducer } from "../graph/messages_reducer.js";
`,
  },
  {
    // The settings of a task in one step. They were merged, made complete, copied and copied again. Only for settings that are complete already, without callbacks and outside of another run
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `const storeOf = (store) =>`,
    to: `function taskSettings(config, options, patch, executionInfo) {
	const values = Object.values(config);
	if (patch.callbacks !== void 0 || values.includes(void 0) || values.includes(null) || typeof config.recursionLimit !== "number" || config.timeout !== void 0 || !Array.isArray(config.tags) || typeof config.configurable?.model === "string" || AsyncLocalStorageProviderSingleton.getRunnableConfig() !== void 0) return {
		...patchConfig(mergeConfigs(config, options), patch),
		executionInfo
	};
	const settings = {
		tags: void 0,
		metadata: void 0,
		recursionLimit: config.recursionLimit,
		runId: void 0,
		...config
	};
	settings.tags = config.tags.length === 0 && !options.tags?.length ? [] : [...new Set(config.tags.concat(options.tags ?? []))];
	settings.metadata = {
		...config.metadata,
		...options.metadata
	};
	if (options.store !== void 0) settings.store = options.store;
	settings.runName = patch.runName;
	settings.configurable = {
		...config.configurable,
		...patch.configurable
	};
	settings.executionInfo = executionInfo;
	return settings;
}
const storeOf = (store) =>`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `config: {
						...patchConfig(mergeConfigs(config, {
							metadata,
							tags: proc.tags,
							...storeOf(extra.store ?? config.store)
						}), {
							runName: packet.node,
							callbacks: manager?.getChild(\`graph:step:\${step}\`),
							configurable: {
								[CONFIG_KEY_TASK_ID]: taskId,
								[CONFIG_KEY_SEND]: (writes_) => _localWrite((items) => writes.push(...items), processes, writes_),
								[CONFIG_KEY_READ]: (select_, fresh_ = false) => _localRead(checkpoint, channels, {
									name: packet.node,
									writes,
									triggers,
									path: translatedTaskPath
								}, select_, fresh_),
								[CONFIG_KEY_CHECKPOINTER]: checkpointer ?? configurable["__pregel_checkpointer"],
								[CONFIG_KEY_CHECKPOINT_MAP]: {
									...configurable[CONFIG_KEY_CHECKPOINT_MAP],
									[parentNamespace]: checkpoint.id
								},
								[CONFIG_KEY_SCRATCHPAD]: _scratchpad({
									pendingWrites: pendingWrites ?? [],
									taskId,
									currentTaskInput: packet.args,
									resumeMap: config.configurable?.[CONFIG_KEY_RESUME_MAP],
									taskCheckpointNamespace,
									pendingWritesIndex: extra.pendingWritesIndex
								}),
								[CONFIG_KEY_PREVIOUS_STATE]: checkpoint.channel_values[PREVIOUS],
								checkpoint_id: void 0,
								checkpoint_ns: taskCheckpointNamespace
							}
						}),
						executionInfo
					},`,
    to: `config: taskSettings(config, {
							metadata,
							tags: proc.tags,
							...storeOf(extra.store ?? config.store)
						}, {
							runName: packet.node,
							callbacks: manager?.getChild(\`graph:step:\${step}\`),
							configurable: {
								[CONFIG_KEY_TASK_ID]: taskId,
								[CONFIG_KEY_SEND]: (writes_) => _localWrite((items) => writes.push(...items), processes, writes_),
								[CONFIG_KEY_READ]: (select_, fresh_ = false) => _localRead(checkpoint, channels, {
									name: packet.node,
									writes,
									triggers,
									path: translatedTaskPath
								}, select_, fresh_),
								[CONFIG_KEY_CHECKPOINTER]: checkpointer ?? configurable["__pregel_checkpointer"],
								[CONFIG_KEY_CHECKPOINT_MAP]: {
									...configurable[CONFIG_KEY_CHECKPOINT_MAP],
									[parentNamespace]: checkpoint.id
								},
								[CONFIG_KEY_SCRATCHPAD]: _scratchpad({
									pendingWrites: pendingWrites ?? [],
									taskId,
									currentTaskInput: packet.args,
									resumeMap: config.configurable?.[CONFIG_KEY_RESUME_MAP],
									taskCheckpointNamespace,
									pendingWritesIndex: extra.pendingWritesIndex
								}),
								[CONFIG_KEY_PREVIOUS_STATE]: checkpoint.channel_values[PREVIOUS],
								checkpoint_id: void 0,
								checkpoint_ns: taskCheckpointNamespace
							}
						}, executionInfo),`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `config: {
							...patchConfig(mergeConfigs(config, {
								metadata,
								tags: proc.tags,
								...storeOf(extra.store ?? config.store)
							}), {
								runName: name,
								callbacks: manager?.getChild(\`graph:step:\${step}\`),
								configurable: {
									[CONFIG_KEY_TASK_ID]: taskId,
									[CONFIG_KEY_SEND]: (writes_) => _localWrite((items) => {
										writes.push(...items);
									}, processes, writes_),
									[CONFIG_KEY_READ]: (select_, fresh_ = false) => _localRead(checkpoint, channels, {
										name,
										writes,
										triggers: [trigger],
										path: taskPath
									}, select_, fresh_),
									[CONFIG_KEY_CHECKPOINTER]: checkpointer ?? configurable["__pregel_checkpointer"],
									[CONFIG_KEY_CHECKPOINT_MAP]: {
										...configurable[CONFIG_KEY_CHECKPOINT_MAP],
										[parentNamespace]: checkpoint.id
									},
									[CONFIG_KEY_SCRATCHPAD]: _scratchpad({
										pendingWrites: pendingWrites ?? [],
										taskId,
										currentTaskInput: val,
										resumeMap: config.configurable?.[CONFIG_KEY_RESUME_MAP],
										taskCheckpointNamespace,
										pendingWritesIndex: extra.pendingWritesIndex
									}),
									[CONFIG_KEY_PREVIOUS_STATE]: checkpoint.channel_values[PREVIOUS],
									checkpoint_id: void 0,
									checkpoint_ns: taskCheckpointNamespace
								}
							}),
							executionInfo
						},`,
    to: `config: taskSettings(config, {
								metadata,
								tags: proc.tags,
								...storeOf(extra.store ?? config.store)
							}, {
								runName: name,
								callbacks: manager?.getChild(\`graph:step:\${step}\`),
								configurable: {
									[CONFIG_KEY_TASK_ID]: taskId,
									[CONFIG_KEY_SEND]: (writes_) => _localWrite((items) => {
										writes.push(...items);
									}, processes, writes_),
									[CONFIG_KEY_READ]: (select_, fresh_ = false) => _localRead(checkpoint, channels, {
										name,
										writes,
										triggers: [trigger],
										path: taskPath
									}, select_, fresh_),
									[CONFIG_KEY_CHECKPOINTER]: checkpointer ?? configurable["__pregel_checkpointer"],
									[CONFIG_KEY_CHECKPOINT_MAP]: {
										...configurable[CONFIG_KEY_CHECKPOINT_MAP],
										[parentNamespace]: checkpoint.id
									},
									[CONFIG_KEY_SCRATCHPAD]: _scratchpad({
										pendingWrites: pendingWrites ?? [],
										taskId,
										currentTaskInput: val,
										resumeMap: config.configurable?.[CONFIG_KEY_RESUME_MAP],
										taskCheckpointNamespace,
										pendingWritesIndex: extra.pendingWritesIndex
									}),
									[CONFIG_KEY_PREVIOUS_STATE]: checkpoint.channel_values[PREVIOUS],
									checkpoint_id: void 0,
									checkpoint_ns: taskCheckpointNamespace
								}
							}, executionInfo),`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `config: {
			...patchConfig(mergeConfigs(config, {
				metadata,
				tags: proc.tags,
				store: extra.store ?? config.store
			}), {
				runName: handlerNodeName,
				callbacks: manager?.getChild(\`graph:step:\${step}\`),
				configurable: {
					[CONFIG_KEY_TASK_ID]: taskId,
					[CONFIG_KEY_SEND]: (writes_) => _localWrite((items) => writes.push(...items), processes, writes_),
					[CONFIG_KEY_READ]: (select_, fresh_ = false) => _localRead(checkpoint, channels, {
						name: handlerNodeName,
						writes,
						triggers,
						path: taskPath
					}, select_, fresh_),
					[CONFIG_KEY_CHECKPOINTER]: checkpointer ?? configurable["__pregel_checkpointer"],
					[CONFIG_KEY_CHECKPOINT_MAP]: {
						...configurable[CONFIG_KEY_CHECKPOINT_MAP],
						[parentNamespace]: checkpoint.id
					},
					[CONFIG_KEY_SCRATCHPAD]: _scratchpad({
						pendingWrites: pendingWrites ?? [],
						taskId,
						currentTaskInput: failedTask.input,
						resumeMap: config.configurable?.[CONFIG_KEY_RESUME_MAP],
						taskCheckpointNamespace
					}),
					[CONFIG_KEY_PREVIOUS_STATE]: checkpoint.channel_values[PREVIOUS],
					[CONFIG_KEY_NODE_ERROR]: new NodeError(String(failedTask.name), error),
					checkpoint_id: void 0,
					checkpoint_ns: taskCheckpointNamespace
				}
			}),
			executionInfo
		},`,
    to: `config: taskSettings(config, {
				metadata,
				tags: proc.tags,
				store: extra.store ?? config.store
			}, {
				runName: handlerNodeName,
				callbacks: manager?.getChild(\`graph:step:\${step}\`),
				configurable: {
					[CONFIG_KEY_TASK_ID]: taskId,
					[CONFIG_KEY_SEND]: (writes_) => _localWrite((items) => writes.push(...items), processes, writes_),
					[CONFIG_KEY_READ]: (select_, fresh_ = false) => _localRead(checkpoint, channels, {
						name: handlerNodeName,
						writes,
						triggers,
						path: taskPath
					}, select_, fresh_),
					[CONFIG_KEY_CHECKPOINTER]: checkpointer ?? configurable["__pregel_checkpointer"],
					[CONFIG_KEY_CHECKPOINT_MAP]: {
						...configurable[CONFIG_KEY_CHECKPOINT_MAP],
						[parentNamespace]: checkpoint.id
					},
					[CONFIG_KEY_SCRATCHPAD]: _scratchpad({
						pendingWrites: pendingWrites ?? [],
						taskId,
						currentTaskInput: failedTask.input,
						resumeMap: config.configurable?.[CONFIG_KEY_RESUME_MAP],
						taskCheckpointNamespace
					}),
					[CONFIG_KEY_PREVIOUS_STATE]: checkpoint.channel_values[PREVIOUS],
					[CONFIG_KEY_NODE_ERROR]: new NodeError(String(failedTask.name), error),
					checkpoint_id: void 0,
					checkpoint_ns: taskCheckpointNamespace
				}
			}, executionInfo),`,
  },
  {
    // The names of the channels were listed again for each loop, with a check of each
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	if (bumpStep) for (const chan in onlyChannels) {
		if (!Object.prototype.hasOwnProperty.call(onlyChannels, chan)) continue;
		const channel`,
    to: `	const names = bumpStep ? Object.keys(onlyChannels) : [];
	for (const chan of names) {
		const channel`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `triggerToNodes)) for (const chan in onlyChannels) {
		if (!Object.prototype.hasOwnProperty.call(onlyChannels, chan)) continue;
`,
    to: `triggerToNodes)) for (const chan of names) {
`,
  },
  {
    // Without a look at each name
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	for (const chan in channelVersions) {
		if (!Object.prototype.hasOwnProperty.call(channelVersions, chan)) continue;
		const version = channelVersions[chan];
		if (maxVersion == null)`,
    to: `	for (const version of Object.values(channelVersions)) {
		if (maxVersion == null)`,
  },
  {
    // The node of the last task, when nothing it is made of changed. It was found only after its writers were copied, and the node for the input was made again for each run
    file: "@langchain/langgraph/dist/pregel/read.js",
    from: `	getNode() {
		const writers = this.getWriters();`,
    to: `	getNode() {
		const made = madeNodes.get(this);
		if (made !== void 0 && made.bound === this.bound && made.tracePolicy === this.tracePolicy && made.writers.length === this.writers.length) {
			let same = true;
			for (let i = 0; same && i < made.writers.length; i += 1) same = made.writers[i] === this.writers[i];
			if (same) return made.node;
		}
		const node = this._makeNode();
		madeNodes.set(this, {
			bound: this.bound,
			tracePolicy: this.tracePolicy,
			writers: [...this.writers],
			node
		});
		return node;
	}
	_makeNode() {
		const writers = this.getWriters();`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/read.js",
    from: `const keptSequences = /* @__PURE__ */ new WeakMap();`,
    to: `const keptSequences = /* @__PURE__ */ new WeakMap();
const madeNodes = /* @__PURE__ */ new WeakMap();`,
  },
  {
    // callbacks without a value are left out once here, not by each task
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const { runId, ...restConfig } = inputConfig;
`,
    to: `		if (inputConfig.callbacks === void 0) delete inputConfig.callbacks;
		const { runId, ...restConfig } = inputConfig;
`,
  },
  {
    // What a write is, is found once for each run, not up to four times. The order and the number of the promises stay
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `		const writes = this.writes.map((write) => {
			if (_isChannelWriteTupleEntry(write) && _isPassthrough(write.value)) return {`,
    to: `		const kinds = _isPassthrough(input) ? void 0 : kindsOf(this.writes);
		const writes = kinds !== void 0 ? this.writes.map((write, i) => {
			if (kinds[i] === "send" || !_isPassthrough(write.value)) return write;
			return kinds[i] === "tuple" ? {
				mapper: write.mapper,
				value: input
			} : {
				channel: write.channel,
				value: input,
				skipNone: write.skipNone,
				mapper: write.mapper
			};
		}) : this.writes.map((write) => {
			if (_isChannelWriteTupleEntry(write) && _isPassthrough(write.value)) return {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `		await ChannelWrite.doWrite(config, writes);
		return input;`,
    to: `		await ChannelWrite.doWrite(config, writes, kinds);
		return input;`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `	static async doWrite(config, writes) {
		for (const w of writes) {`,
    to: `	static async doWrite(config, writes, kinds) {
		if (kinds === void 0) for (const w of writes) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `		for (const w of writes) if (_isSend(w)) writeEntries.push([TASKS, w]);
		else if (_isChannelWriteTupleEntry(w)) {`,
    to: `		let next = 0;
		for (const w of writes) {
			const kind = kinds?.[next++];
			if (kind === void 0 ? _isSend(w) : kind === "send") writeEntries.push([TASKS, w]);
			else if (kind === void 0 ? _isChannelWriteTupleEntry(w) : kind === "tuple") {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `		} else if (_isChannelWriteEntry(w)) {
			const mappedValue`,
    to: `		} else if (kind === "entry" || _isChannelWriteEntry(w)) {
			const mappedValue`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `		} else throw new Error(\`Invalid write entry: \${JSON.stringify(w)}\`);
`,
    to: `		} else throw new Error(\`Invalid write entry: \${JSON.stringify(w)}\`);
		}
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `const IS_WRITER = Symbol("IS_WRITER");`,
    to: `const IS_WRITER = Symbol("IS_WRITER");
/** Without a value when a write is not allowed: then each check runs, and throws */
function kindsOf(writes) {
	const kinds = [];
	for (const write of writes) if (_isSend(write)) kinds.push("send");
	else if (_isChannelWriteEntry(write)) {
		if (write.channel === "__pregel_tasks") return;
		kinds.push("entry");
	} else if (_isChannelWriteTupleEntry(write)) kinds.push("tuple");
	else return;
	return kinds;
}`,
  },
  {
    // The symbol was looked up for each value
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `function _isSkipWrite(x) {
	return typeof x === "object" && x?.[Symbol.for("LG_SKIP_WRITE")] !== void 0;`,
    to: `const SKIP_WRITE = Symbol.for("LG_SKIP_WRITE");
const IS_PASSTHROUGH = Symbol.for("LG_PASSTHROUGH");
function _isSkipWrite(x) {
	return typeof x === "object" && x?.[SKIP_WRITE] !== void 0;`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `	return typeof x === "object" && x?.[Symbol.for("LG_PASSTHROUGH")] !== void 0;`,
    to: `	return typeof x === "object" && x?.[IS_PASSTHROUGH] !== void 0;`,
  },
  {
    // One signal is found without a set and two arrays
    file: "@langchain/langgraph/dist/pregel/utils/index.js",
    from: `function combineAbortSignals(...x) {
`,
    to: `function combineAbortSignals(...x) {
	let only;
	let several = false;
	for (const signal of x) if (signal) {
		if (only === void 0) only = signal;
		else if (only !== signal) several = true;
	}
	if (!several) return {
		signal: only,
		dispose: void 0
	};
`,
  },
  {
    // The tool call is copied only when something is left out
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	if (typeof packet.args !== "object" || packet.args === null) return packet;
`,
    to: `	if (typeof packet.args !== "object" || packet.args === null) return packet;
	if (packet.timeout === void 0 && !Object.keys(packet.args).some((key) => channels[key]?.lc_graph_name === "UntrackedValue")) return packet;
`,
  },
  {
    // Without delta channels there is nothing to count
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			newCounters = advanceDeltaCounters(`,
    to: `			newCounters = !this.hasDeltaChannels ? {} : advanceDeltaCounters(`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		this.hasUntrackedChannels =`,
    to: `		this.hasDeltaChannels = Object.keys(this.deltaChannels).length > 0;
		this.hasUntrackedChannels =`,
  },
  {
    // Without a check of each name and an object for the mark
    file: "@langchain/langgraph/dist/channels/base.js",
    from: `	for (const k in filteredChannels) {
		if (!Object.prototype.hasOwnProperty.call(filteredChannels, k)) continue;
		const channelValue = checkpoint.channel_values[k];
		newChannels[k] = filteredChannels[k].fromCheckpoint(channelValue);
	}
	Object.assign(newChannels, { [IS_ONLY_BASE_CHANNEL]: true });`,
    to: `	for (const k of Object.keys(filteredChannels)) {
		const channelValue = checkpoint.channel_values[k];
		newChannels[k] = filteredChannels[k].fromCheckpoint(channelValue);
	}
	newChannels[IS_ONLY_BASE_CHANNEL] = true;`,
  },
  {
    // The high part changes every seven minutes
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `		const high = (time / 4294967296 * 1e4 & 0xfffffff).toString(16).padStart(7, "0");
		const low = (((time & 0xfffffff) * 1e4 + lastNsecs) % 4294967296).toString(16).padStart(8, "0");`,
    to: `		const highBits = time / 4294967296 * 1e4 & 0xfffffff;
		if (highBits !== lastHighBits) {
			lastHighBits = highBits;
			lastHigh = highBits.toString(16).padStart(7, "0");
		}
		const high = lastHigh;
		let low = (((time & 0xfffffff) * 1e4 + lastNsecs) % 4294967296).toString(16);
		if (low.length < 8) low = low.padStart(8, "0");`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `let lastNsecs = 0;
`,
    to: `let lastNsecs = 0;
let lastHighBits = -1;
let lastHigh = "";
`,
  },
  {
    // One complete config is copied as a whole, not key by key
    file: "@langchain/core/dist/runnables/config.js",
    from: `function mergeConfigs(...configs) {
`,
    to: `/** The copy of the only config, when copying each key would give the same */
function copyOfOne(options) {
	if (Object.values(options).includes(null) || "callbacks" in options && !options.callbacks || "tags" in options && !Array.isArray(options.tags)) return;
	const copy = { ...options };
	if ("metadata" in options) copy.metadata = { ...options.metadata };
	if ("tags" in options) copy.tags = options.tags.length === 0 ? [] : [...new Set(options.tags)];
	if ("configurable" in options) copy.configurable = { ...options.configurable };
	return copy;
}
function mergeConfigs(...configs) {
	const only = configs.length === 2 && !configs[0] ? configs[1] : configs.length === 1 ? configs[0] : void 0;
	if (only) {
		const copied = copyOfOne(only);
		if (copied !== void 0) return copied;
	}
`,
  },
  {
    // One new message is put after messages that are complete already, without a look for other forms of each
    file: "@langchain/langgraph/dist/graph/messages_reducer.js",
    from: `function messagesStateReducer(left, right) {
`,
    to: `/** Classes of whole messages: no chunk, which is made a message, and no RemoveMessage */
const WHOLE_MESSAGES = new Set([
	HumanMessage,
	AIMessage,
	SystemMessage,
	ToolMessage
]);
function isWholeMessage(message) {
	return typeof message === "object" && message !== null && WHOLE_MESSAGES.has(message.constructor) && typeof message.id === "string";
}
function withOneMessage(left, message) {
	if (!isWholeMessage(message)) return;
	let index = left.length;
	for (let i = 0; i < left.length; i += 1) {
		if (!isWholeMessage(left[i])) return;
		if (left[i].id === message.id) index = i;
	}
	const merged = [...left];
	merged[index] = message;
	return merged;
}
function messagesStateReducer(left, right) {
	if (Array.isArray(left) && Array.isArray(right) && right.length === 1) {
		const merged = withOneMessage(left, right[0]);
		if (merged !== void 0) return merged;
	}
`,
  },
  {
    // Used by the change below
    file: "@langchain/langgraph/dist/graph/messages_reducer.js",
    from: `export { REMOVE_ALL_MESSAGES, inputMessageId,`,
    to: `export { REMOVE_ALL_MESSAGES, isWholeMessage, inputMessageId,`,
  },
  {
    // A whole message with an id is known by its class
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	return BaseMessage.isInstance(item) && !!item.id;`,
    to: `	return isWholeMessage(item) && item.id !== "" || BaseMessage.isInstance(item) && !!item.id;`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `isMessagesStateReducer, isUuid } from "../graph/messages_reducer.js";`,
    to: `isMessagesStateReducer, isUuid, isWholeMessage } from "../graph/messages_reducer.js";`,
  },
  {
    // Channels that hold no messages are left out at once
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		const channel = channels[String(channelName)];
		const newValue = channelName`,
    to: `		const channel = channels[String(channelName)];
		if (channelName !== "__start__" && channel !== void 0 && channel.lc_graph_name !== "DeltaChannel" && channel.lc_graph_name !== "BinaryOperatorAggregate") continue;
		const newValue = channelName`,
  },
  {
    // The tags were for mappers, and these writes have none
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `			await ChannelWrite.doWrite({
				...config,
				tags: (config.tags ?? []).concat([TAG_HIDDEN])
			}, writes);
		};`,
    to: `			await ChannelWrite.doWrite(config, writes);
		};`,
  },
  {
    // Each group of writes was looked up twice
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		pendingWritesByChannel[chan] ??= [];
		pendingWritesByChannel[chan].push(val);`,
    to: `		const group = pendingWritesByChannel[chan];
		if (group === void 0) pendingWritesByChannel[chan] = [val];
		else group.push(val);`,
  },
  {
    // invoke reads all of the run itself when no signal can stop it. An object that sets a context for each read stood in between
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `			const ownConfig = ensureConfig(config);
			const values = new AsyncGeneratorWithSetup({`,
    to: `			const ownConfig = ensureConfig(config);
			if (ownConfig.signal === void 0) {
				const all = [];
				await AsyncLocalStorageProviderSingleton.runWithConfig(pickRunnableConfigKeys(ownConfig), async () => {
					for await (const value of this._streamIterator(input, ownConfig, READ_BY_INVOKE)) all.push(value);
				}, true);
				return all;
			}
			const values = new AsyncGeneratorWithSetup({`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		for await (const chunk of stream) if (streamMode === "values") if (isInterrupted(chunk)) interruptChunks.push(chunk[INTERRUPT]);
		else latest = chunk;
		else chunks.push(chunk);
`,
    to: `		const take = (chunk) => {
			if (streamMode === "values") if (isInterrupted(chunk)) interruptChunks.push(chunk[INTERRUPT]);
			else latest = chunk;
			else chunks.push(chunk);
		};
		if (Array.isArray(stream)) stream.forEach(take);
		else for await (const chunk of stream) take(chunk);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `import { ensureConfig } from "@langchain/core/runnables";
`,
    to: `import { ensureConfig, pickRunnableConfigKeys } from "@langchain/core/runnables";
import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";
`,
  },
  {
    // Without a checkpointer nothing of a step is saved: the next checkpoint only gets a new id
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		const doCheckpoint = this.checkpointer != null && (this.durability !== "exit" || exiting);
`,
    to: `		if (!exiting && this.checkpointer == null && !this.hasDeltaChannels && !this._deltaWritesVersioned && inputMetadata.counters_since_delta_snapshot === void 0) {
			this.checkpointMetadata = {
				...inputMetadata,
				step: this.step,
				parents: this.config.configurable?.["checkpoint_map"] ?? {}
			};
			const last = this.checkpoint;
			this.checkpoint = {
				v: 4,
				id: uuid6(this.step),
				ts: last.ts ?? (/* @__PURE__ */ new Date()).toISOString(),
				channel_values: last.channel_values,
				channel_versions: last.channel_versions,
				versions_seen: last.versions_seen
			};
			this.step += 1;
			return;
		}
		const doCheckpoint = this.checkpointer != null && (this.durability !== "exit" || exiting);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `copyCheckpoint, emptyCheckpoint, uuid5 } from`,
    to: `copyCheckpoint, emptyCheckpoint, uuid5, uuid6 } from`,
  },
  {
    // A new checkpoint without a saver has nothing to replay
    file: "@langchain/langgraph/dist/channels/base.js",
    from: `	const { saver, config } = options ?? {};
	const filteredSpecs = getOnlyChannels(specs);`,
    to: `	const { saver, config } = options ?? {};
	if (saver === void 0 && Object.keys(checkpoint.channel_versions).length === 0) return channels;
	const filteredSpecs = getOnlyChannels(specs);`,
  },
  {
    // One node needs no sorting
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		return [...triggeredNodes].sort();`,
    to: `		return triggeredNodes.size < 2 ? [...triggeredNodes] : [...triggeredNodes].sort();`,
  },
  {
    // Most tasks have nothing to resume
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `			const result = pendingWritesIndex ? (pendingWritesIndex.resumeByTaskId.get(taskId) ?? []).flat() :`,
    to: `			const result = pendingWritesIndex ? pendingWritesIndex.resumeByTaskId.get(taskId)?.flat() ?? [] :`,
  },
  {
    // A loop in place of a callback for each message
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	if (Array.isArray(value) ? value.every(hasMessageId) : hasMessageId(value)) return value;`,
    to: `	if (Array.isArray(value)) {
		let i = 0;
		while (i < value.length && (hasMessageId(value[i]) || !(i in value))) i += 1;
		if (i >= value.length) return value;
	} else if (hasMessageId(value)) return value;`,
  },
  {
    // The first messages of a state are taken as they are when they are whole and each has its own id
    file: "@langchain/langgraph/dist/graph/messages_reducer.js",
    from: `	const leftArray = Array.isArray(left) ? left : [left];
	const rightArray = Array.isArray(right) ? right : [right];
	const leftMessages`,
    to: `	if (Array.isArray(left) && left.length === 0 && Array.isArray(right) && right.length > 1) {
		const ids = new Set();
		for (const message of right) {
			if (!isWholeMessage(message)) break;
			ids.add(message.id);
		}
		if (ids.size === right.length) return [...right];
	}
	const leftArray = Array.isArray(left) ? left : [left];
	const rightArray = Array.isArray(right) ? right : [right];
	const leftMessages`,
  },
  {
    // A step with one task needs no race between tasks: it is awaited directly, until it starts another task or fails
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `		const taskStream = this._executeTasksWithRetry(pendingTasks, {
			signals,
			retryPolicy,
			maxConcurrency
		});
		for await (const { task, error, signalAborted } of taskStream) {
			this._commit(task, error);
			if (error !== void 0 && this.handledExceptions.has(error)) continue;`,
    to: `		const settle = ({ task, error, signalAborted }) => {
			this._commit(task, error);
			if (error !== void 0 && this.handledExceptions.has(error)) return;`,
  },
  {
    // The end of the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `				if (!isInvalidResume(error)) exceptionSignalController.abort();
				nodeErrors.add(error);
			}
		}
`,
    to: `				if (!isInvalidResume(error)) exceptionSignalController.abort();
				nodeErrors.add(error);
			}
		};
		const alone = pendingTasks.length === 1 && !this.loop.isNested && signals.externalAbortSignal === void 0 && signals.timeoutAbortSignal === void 0 && (maxConcurrency === void 0 || maxConcurrency > 0);
		const started = alone ? await this._executeOnlyTask(pendingTasks[0], signals.composedAbortSignal, retryPolicy, settle) : void 0;
		if (!alone || started !== void 0) for await (const settled of this._executeTasksWithRetry(pendingTasks, {
			signals,
			retryPolicy,
			maxConcurrency
		}, started)) settle(settled);
`,
  },
  {
    // Used by the changes above. What it returns is taken over by the general way: the tasks that run, when there are others or the only one failed
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `	async *_executeTasksWithRetry(tasks, options) {
		const { retryPolicy, maxConcurrency, signals } = options ?? {};
		const barrier = createPromiseBarrier();
		const executingTasksMap = /* @__PURE__ */ new Map();
		const thisCall = {`,
    to: `	async _executeOnlyTask(task, signal, retryPolicy, settle) {
		const executingTasksMap = /* @__PURE__ */ new Map();
		const started = {
			executingTasksMap,
			barrier: void 0,
			retryPolicy,
			scheduleTask: async (task, writeIdx, call) => this.loop.acceptPush(task, writeIdx, call)
		};
		const settled = await new Promise((resolve) => {
			started.barrier = { next: () => resolve(PROMISE_ADDED_SYMBOL) };
			const running = _runWithRetry(task, retryPolicy, { [CONFIG_KEY_CALL]: call?.bind(started, this, task) }, signal).catch((error) => {
				return {
					task,
					error,
					signalAborted: signal?.aborted
				};
			});
			executingTasksMap.set(task.id, running);
			running.then(resolve);
		});
		if (settled === PROMISE_ADDED_SYMBOL || settled.error !== void 0) return started;
		settle(settled);
		executingTasksMap.delete(task.id);
		return executingTasksMap.size > 0 ? started : void 0;
	}
	async *_executeTasksWithRetry(tasks, options, started) {
		const { retryPolicy, maxConcurrency, signals } = options ?? {};
		const barrier = createPromiseBarrier();
		const executingTasksMap = started?.executingTasksMap ?? /* @__PURE__ */ new Map();
		if (started !== void 0) started.barrier = barrier;
		const thisCall = started ?? {`,
  },
  {
    // Used by the changes above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `		let startedTasksCount = 0;`,
    to: `		let startedTasksCount = started === void 0 ? 0 : tasks.length;`,
  },
  {
    // The patched settings are a new object already
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `	if (configurable) config = patchConfigurable(config, configurable);
	config = {
		...config,
		signal
	};`,
    to: `	if (configurable) {
		config = patchConfigurable(config, configurable);
		config.signal = signal;
	} else config = {
		...config,
		signal
	};`,
  },
  {
    // Tells the sequence of the node that no other task runs: see RunnableSequence
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `		const settled = await new Promise((resolve) => {
			started.barrier = { next: () => resolve(PROMISE_ADDED_SYMBOL) };`,
    to: `		signal[ALONE] = true;
		const settled = await new Promise((resolve) => {
			started.barrier = { next: () => {
				signal[ALONE] = false;
				resolve(PROMISE_ADDED_SYMBOL);
			} };`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `const PROMISE_ADDED_SYMBOL = Symbol.for("promiseAdded");`,
    to: `const PROMISE_ADDED_SYMBOL = Symbol.for("promiseAdded");
const ALONE = Symbol.for("langgraph.alone");`,
  },
  {
    // The writes and routes after the only task of a step run at once, not each through several promises. runNow says whether it did the step; what it gives on is its input
    file: "@langchain/core/dist/runnables/base.js",
    from: `			for (let i = 0; i < initialSteps.length; i += 1) {
				const promise = initialSteps[i].invoke(nextStepInput, usesOnlySend(`,
    to: `			for (let i = 0; i < initialSteps.length; i += 1) {
				if (initialSteps[i].runNow !== void 0 && runsNow(config, nextStepInput, runManager) && initialSteps[i].runNow(nextStepInput, config)) continue;
				const promise = initialSteps[i].invoke(nextStepInput, usesOnlySend(`,
  },
  {
    // The same for the last step
    file: "@langchain/core/dist/runnables/base.js",
    from: `			finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(`,
    to: `			if (this.last.runNow !== void 0 && runsNow(config, nextStepInput, runManager) && this.last.runNow(nextStepInput, config)) finalOutput = nextStepInput;
			else finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(`,
  },
  {
    // Used by the changes above
    file: "@langchain/core/dist/runnables/base.js",
    from: `const usesOnlySend = (step, config, input, runManager) =>`,
    to: `const ALONE = Symbol.for("langgraph.alone");
const runsNow = (config, input, runManager) => runManager === void 0 && config.callbacks === void 0 && config.signal?.[ALONE] === true && !config.signal.aborted && typeof config.configurable?.__pregel_send === "function" && !Runnable.isRunnable(input);
const usesOnlySend = (step, config, input, runManager) =>`,
  },
  {
    // Does all of a write at once, unless something in it may have to wait
    file: "@langchain/langgraph/dist/pregel/write.js",
    from: `	async _write(input, config) {`,
    to: `	runNow(input, config) {
		if (!this.usesOnlySend || _isPassthrough(input)) return false;
		const entries = [];
		for (const write of this.writes) if (_isSend(write)) entries.push([TASKS, write]);
		else if (_isChannelWriteEntry(write)) {
			if (write.channel === "__pregel_tasks" || write.mapper !== void 0) return false;
			const value = _isPassthrough(write.value) ? input : write.value;
			if (!_isSkipWrite(value) && !(write.skipNone && value === void 0)) entries.push([write.channel, value]);
		} else {
			const updates = _isChannelWriteTupleEntry(write) && _isPassthrough(write.value) ? write.mapper.func?.updatesNow?.(input) : void 0;
			if (updates === void 0) return false;
			for (const update of updates) entries.push(update);
		}
		config.configurable[CONFIG_KEY_SEND](entries);
		return true;
	}
	async _write(input, config) {`,
  },
  {
    // The updates of a plain object or of commands that need no validation, for runNow of ChannelWrite
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `		const stateWriteEntries = [{`,
    to: `		_getUpdates.updatesNow = (input) => {
			const commands = Array.isArray(input) ? input : isCommand(input) ? [input] : void 0;
			if (typeof input !== "object" || input === null || commands !== void 0 && (commands.length === 0 || !commands.every((command) => isCommand(command) && command.graph !== Command.PARENT))) return;
			const schemaDef = this.builder._schemaRuntimeDefinition;
			const isStateSchema = StateSchema.isInstance(schemaDef);
			if (!isStateSchema && isInteropZodObject(schemaDef)) return;
			const updates = (commands === void 0 ? Object.entries(input) : commands.length === 1 ? commands[0]._updateAsTuples() : commands.flatMap((command) => command._updateAsTuples())).filter(([k]) => outputKeys.includes(k));
			if (isStateSchema && updates.length > 0 && !(updates.length === 1 && schemaDef.takesAsIs?.(updates[0][0], updates[0][1]))) return;
			return updates;
		};
		const stateWriteEntries = [{`,
  },
  {
    // What the writer of a branch writes, for runNow of a branch
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `			await ChannelWrite.doWrite(config, writes);
		};
`,
    to: `			await ChannelWrite.doWrite(config, writes);
		};
		branchWriter.entriesOf = (packets) => {
			const entries = [];
			for (const p of packets) if (_isSend(p)) entries.push([TASKS, p]);
			else if (p !== END) entries.push([\`branch:to:\${p}\`, start]);
			return entries;
		};
`,
  },
  {
    // Used by _routeNow of a branch
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `function _getControlBranch() {`,
    to: `_controlBranch.neverWaits = true;
function _getControlBranch() {`,
  },
  {
    // Follows a branch at once when nothing in it has to wait: that of commands, and one that only reads the state
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `		return ChannelWrite.registerWriter(new RunnableCallable({
			name: "<branch_run>",`,
    to: `		return ChannelWrite.registerWriter(Object.defineProperty(new RunnableCallable({
			name: "<branch_run>",`,
  },
  {
    // The end of the change above
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `					if (e.name === NodeInterrupt.unminifiable_name) console.warn("[WARN]: 'NodeInterrupt' thrown in conditional edge. This is likely a bug in your graph implementation.\\nNodeInterrupt should only be thrown inside a node, not in edge conditions.");
					throw e;
				}
			}
		}));
	}
`,
    to: `					if (e.name === NodeInterrupt.unminifiable_name) console.warn("[WARN]: 'NodeInterrupt' thrown in conditional edge. This is likely a bug in your graph implementation.\\nNodeInterrupt should only be thrown inside a node, not in edge conditions.");
					throw e;
				}
			}
		}), "runNow", { value: (input, config) => this._routeNow(input, config, writer, reader) }));
	}
	_routeNow(input, config, writer, reader) {
		const func = this.path.func;
		if (writer.entriesOf === void 0) return false;
		let result;
		if (reader === void 0) {
			if (func?.neverWaits !== true) return false;
			result = func(input);
		} else {
			if (this.path.constructor !== RunnableLambda || func?.[READS_ONLY_STATE] !== true) return false;
			result = func(reader(config, func[READS_LAST_MESSAGE] === true ? "lastMessage" : true));
		}
		const entries = writer.entriesOf(this._destinations(result));
		if (entries.length > 0) config.configurable.__pregel_send(entries);
		return true;
	}
	_destinations(result) {
		if (!Array.isArray(result)) result = [result];
		let destinations;
		if (this.ends) destinations = result.map((r) => _isSend(r) ? r : this.ends[r]);
		else destinations = result;
		if (destinations.some((dest) => !dest)) throw new Error("Branch condition returned unknown or null destination");
		if (destinations.filter(_isSend).some((packet) => packet.node === "__end__")) throw new InvalidUpdateError("Cannot send a packet to the END node");
		return destinations;
	}
`,
  },
  {
    // The checks of a route are shared with the change above
    file: "@langchain/langgraph/dist/graph/graph.js",
    from: `		if (!Array.isArray(result)) result = [result];
		let destinations;
		if (this.ends) destinations = result.map((r) => _isSend(r) ? r : this.ends[r]);
		else destinations = result;
		if (destinations.some((dest) => !dest)) throw new Error("Branch condition returned unknown or null destination");
		if (destinations.filter(_isSend).some((packet) => packet.node === "__end__")) throw new InvalidUpdateError("Cannot send a packet to the END node");
		return await writer(destinations, config) ?? input;`,
    to: `		return await writer(this._destinations(result), config) ?? input;`,
  },
  {
    // Used by a change above
    file: "@langchain/langgraph/dist/graph/state.js",
    from: `SELF, START, TAG_HIDDEN, _getOverwriteValue, _isSend, isCommand, isInterrupted } from`,
    to: `SELF, START, TAG_HIDDEN, TASKS, _getOverwriteValue, _isSend, isCommand, isInterrupted } from`,
  },
  {
    // invoke of a run that is not inside another one collects its values without a generator: see _collect
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `				await AsyncLocalStorageProviderSingleton.runWithConfig(pickRunnableConfigKeys(ownConfig), async () => {
					for await (`,
    to: `				const collects = ownConfig.streamMode === "values" && !ownConfig.subgraphs && !("version" in ownConfig) && ownConfig.configurable?.["__pregel_read"] === void 0 && this._streamIterator === Pregel.prototype._streamIterator;
				await AsyncLocalStorageProviderSingleton.runWithConfig(pickRunnableConfigKeys(ownConfig), collects ? () => this._collect(input, ownConfig, all) : async () => {
					for await (`,
  },
  {
    // What _streamIterator does for invoke with the values of the whole run, as one function: the same steps in the same order
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `	async *_streamIterator(input, options, reader) {`,
    to: `	async _collect(input, options, all) {
		const inputConfig = ensureLangGraphConfig(this.config, options);
		if (inputConfig.recursionLimit === void 0 || inputConfig.recursionLimit < 1) throw new Error(\`Passed "recursionLimit" must be at least 1.\`);
		if (this.checkpointer !== void 0 && this.checkpointer !== false && inputConfig.configurable === void 0) throw new Error(\`Checkpointer requires one or more of the following "configurable" keys: "thread_id", "checkpoint_ns", "checkpoint_id"\`);
		const validInput = await this._validateInput(input);
		if (inputConfig.callbacks === void 0) delete inputConfig.callbacks;
		const { runId, ...restConfig } = inputConfig;
		const [debug, streamMode, , outputKeys, config, interruptBefore, interruptAfter, checkpointer, store, , cache, durability] = this._defaults(restConfig);
		config.metadata = {
			ls_integration: "langgraph",
			...config.metadata
		};
		if (typeof config.context !== "undefined") config.context = await this._validateContext(config.context);
		else config.configurable = await this._validateContext(config.configurable);
		const stream = new CollectedValues(new Set(streamMode));
		config.configurable = this._ownCheckpointConfig(config).configurable;
		config.writer ??= (chunk) => {};
		config.interrupt ??= this.userInterrupt ?? interrupt;
		if (config.serverInfo == null) {
			const serverInfo = _buildServerInfo(config);
			if (serverInfo !== void 0 || "serverInfo" in config) config.serverInfo = serverInfo;
		}
		config.control ??= new RunControl();
		const callbackManagerOptions = { tracerInheritableMetadata: _getTracingMetadataDefaults(config) };
		const runManager = await (await CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata, void 0, callbackManagerOptions))?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), runId, void 0, void 0, void 0, config?.runName ?? this.getName());
		const dispatchGraphCallbacks = getGraphCallbackDispatcher(runManager);
		const channelSpecs = getOnlyChannels(this.channels);
		let loop;
		let loopError;
		try {
			loop = await PregelLoop.initialize({
				input: validInput,
				config,
				checkpointer,
				nodes: this.nodes,
				channelSpecs,
				outputKeys,
				streamKeys: this.streamChannelsAsIs,
				store,
				cache,
				stream,
				interruptAfter,
				interruptBefore,
				manager: runManager,
				hasGraphCallbacks: dispatchGraphCallbacks !== void 0,
				debug: this.debug,
				triggerToNodes: this.triggerToNodes,
				durability
			});
			const runner = new PregelRunner({
				loop,
				nodeFinished: config.configurable?.[CONFIG_KEY_NODE_FINISHED]
			});
			await this._runLoop({
				loop,
				runner,
				debug,
				config,
				emitLifecycleEvents: dispatchGraphCallbacks
			});
			if (durability === "sync") await Promise.all(loop.checkpointerPromises ?? []);
		} catch (e) {
			loopError = e;
		}
		try {
			if (loop?.store) await loop.store.stop();
			if (loop?.cache) await loop.cache.stop();
			if (loop?.checkpointerPromises?.length) await Promise.all(loop.checkpointerPromises);
		} catch (e) {
			loopError = loopError ?? e;
		}
		stream.close();
		if (loopError) {
			await runManager?.handleChainError(loopError);
			throw loopError;
		}
		for (const chunk of stream.chunks) {
			if (chunk === void 0) throw new Error("Data structure error.");
			if (streamMode.includes(chunk[1])) all.push(chunk[2]);
		}
		if (stream.lastValues?.length === 1) all.push(stream.lastValues[0]);
		if (runManager !== void 0) await runManager.handleChainEnd(loop?.output ?? {}, runId, void 0, void 0, void 0);
	}
	async *_streamIterator(input, options, reader) {`,
  },
  {
    // Without a cache there are no cached writes to wait for
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `				for (const { task } of await loop._matchCachedWrites())`,
    to: `				if (loop.cache !== void 0 || loop.waits) for (const { task } of await loop._matchCachedWrites())`,
  },
  {
    // Only debug wants the writes of the step as one list
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `					onStepWrite: (step, writes) => {
						if (debug) printStepWrites(step, writes, this.streamChannelsList);
					},`,
    to: `					onStepWrite: debug ? (step, writes) => {
						printStepWrites(step, writes, this.streamChannelsList);
					} : void 0,`,
  },
  {
    // The values are there at once, so only a run that somebody can watch, stop or save waits as before: see waits
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			const valuesOutput = await outputValues(this.outputKeys, writes, this.channels);
			if (this._exitDeltaWrites`,
    to: `			let valuesOutput = outputValues(this.outputKeys, writes, this.channels);
			if (this.waits) valuesOutput = await valuesOutput;
			if (this._exitDeltaWrites`,
  },
  {
    // The same: _putCheckpoint returns nothing to wait for
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			await this._putCheckpoint({ source: "loop" });`,
    to: `			this._putCheckpoint({ source: "loop" });
			if (this.waits) await void 0;`,
  },
  {
    // The same for the input
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			const inputWrites = await gatherIterator(mapInput(inputKeys, this.input));`,
    to: `			const inputWrites = this.waits ? await gatherIterator(mapInput(inputKeys, this.input)) : [...mapInput(inputKeys, this.input)];`,
  },
  {
    // The same for the snapshot of the input
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `				await this._putCheckpoint({ source: "input" });
				this.input = INPUT_DONE;
			} else if`,
    to: `				this._putCheckpoint({ source: "input" });
				if (this.waits) await void 0;
				this.input = INPUT_DONE;
			} else if`,
  },
  {
    // Whether the order of the promises of this run can be seen: by a reader of its stream, an abort, a checkpointer or the run around it
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		this.isNested = params.isNested;`,
    to: `		this.isNested = params.isNested;
		this.waits = params.isNested || params.stream?.lastValues === void 0 || params.checkpointer != null || params.config.signal !== void 0;`,
  },
  {
    // Compares instead of making a list for it
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		if (![INPUT_DONE, INPUT_RESUMING].includes(this.input)) await`,
    to: `		let finishTaskList;
		if (this.input !== INPUT_DONE && this.input !== INPUT_RESUMING) await`,
  },
  {
    // Lists the tasks once
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		} else if (Object.values(this.tasks).every((task) => task.writes.length > 0)) {
			const finishTaskList = Object.values(this.tasks);
			const writes = finishTaskList.flatMap((t) => t.writes);`,
    to: `		} else if ((finishTaskList = Object.values(this.tasks)).every((task) => task.writes.length > 0)) {
			const writes = finishTaskList.length === 1 ? finishTaskList[0].writes : finishTaskList.flatMap((t) => t.writes);`,
  },
  {
    // Looks for writes to delta channels only when there are such channels
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			for (const [ch, v] of deltaChannelWrites(this.channels, writes)) if (_isOverwriteValue(v)) this._deltaChannelsForcedSnapshot.add(ch);
			if (this._resume`,
    to: `			if (this.hasDeltaChannels) for (const [ch, v] of deltaChannelWrites(this.channels, writes)) if (_isOverwriteValue(v)) this._deltaChannelsForcedSnapshot.add(ch);
			if (this._resume`,
  },
  {
    // Nothing reads it
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			isResuming: this.isResuming,
			manager: this.manager,
			store: this.store,
			stream: this.stream,
			triggerToNodes`,
    to: `			manager: this.manager,
			store: this.store,
			stream: this.stream,
			triggerToNodes`,
  },
  {
    // Looks for both kinds of channels in one pass
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		this.deltaChannels = Object.fromEntries(Object.entries(this.channels).filter(([, c]) => isDeltaChannel(c)));
		this.hasDeltaChannels = Object.keys(this.deltaChannels).length > 0;`,
    to: `		this.deltaChannels = {};
		this.hasDeltaChannels = false;
		this.hasUntrackedChannels = false;
		for (const k of Object.keys(this.channels)) {
			const kind = this.channels[k].lc_graph_name;
			if (kind === "DeltaChannel") {
				this.deltaChannels[k] = this.channels[k];
				this.hasDeltaChannels = true;
			} else if (kind === "UntrackedValue") this.hasUntrackedChannels = true;
		}`,
  },
  {
    // Done above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		this.hasUntrackedChannels = Object.values(this.channels).some((c) => c.lc_graph_name === "UntrackedValue");
`,
    to: ``,
  },
  {
    // No nodes to stop at, nothing to find out
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function shouldInterrupt(checkpoint, interruptNodes, tasks) {`,
    to: `function shouldInterrupt(checkpoint, interruptNodes, tasks) {
	if (Array.isArray(interruptNodes) && interruptNodes.length === 0) return false;`,
  },
  {
    // Mostly one node follows: a set and sorting only for more
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		const triggeredNodes = /* @__PURE__ */ new Set();
		for (const channel of extra.updatedChannels) {
			const nodeIds = extra.triggerToNodes[channel];
			for (const id of nodeIds ?? []) triggeredNodes.add(id);
		}
		return triggeredNodes.size < 2 ? [...triggeredNodes] : [...triggeredNodes].sort();`,
    to: `		const found = [];
		for (const channel of extra.updatedChannels) {
			const nodeIds = extra.triggerToNodes[channel];
			if (nodeIds != null) for (const id of nodeIds) if (found.length === 0 || found[0] !== id) found.push(id);
		}
		return found.length < 2 ? found : [...new Set(found)].sort();`,
  },
  {
    // Without pending writes the index is always the same
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _indexPendingWrites(pendingWrites) {`,
    to: `const NO_PENDING_WRITES = {
	nullResume: void 0,
	resumeByTaskId: /* @__PURE__ */ new Map(),
	successfulWriteTaskIds: /* @__PURE__ */ new Set()
};
function _indexPendingWrites(pendingWrites) {
	if (!pendingWrites || pendingWrites.length === 0) return NO_PENDING_WRITES;`,
  },
  {
    // Tells only the channels about a finished step that can change by it
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	const names = bumpStep ? Object.keys(onlyChannels) : [];
	for (const chan of names) {
		const channel = onlyChannels[chan];
		if (channel`,
    to: `	const names = bumpStep ? channelsOfStep(onlyChannels) : [];
	for (const chan of names) {
		const channel = onlyChannels[chan];
		if (channel`,
  },
  {
    // Used by the change above: an update without values and finish do nothing in the other channels
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _applyWrites(checkpoint, channels, tasks,`,
    to: `const CHANNELS_OF_STEP = Symbol("channelsOfStep");
function channelsOfStep(channels) {
	let names = channels[CHANNELS_OF_STEP];
	if (names === void 0) {
		names = Object.keys(channels).filter((k) => channels[k].finish !== BaseChannel.prototype.finish || channels[k].update !== LastValue.prototype.update && channels[k].update !== BinaryOperatorAggregate.prototype.update);
		Object.defineProperty(channels, CHANNELS_OF_STEP, { value: names });
	}
	return names;
}
function _applyWrites(checkpoint, channels, tasks,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `import { createCheckpoint, emptyChannels, getOnlyChannels, isDeltaChannel } from "../channels/base.js";`,
    to: `import { BaseChannel, createCheckpoint, emptyChannels, getOnlyChannels, isDeltaChannel } from "../channels/base.js";
import { BinaryOperatorAggregate } from "../channels/binop.js";
import { LastValue } from "../channels/last_value.js";`,
  },
  {
    // Only the middleware around the model call reads the state and the runtime of the request
    file: "langchain/dist/agents/nodes/AgentNode.js",
    from: `			tools: this.#options.toolClasses,
			state,
			runtime: Object.freeze({`,
    to: `			tools: this.#options.toolClasses,
			state,
			runtime: wrapperMiddleware.length === 0 ? void 0 : Object.freeze({`,
  },
  {
    // Twelve times per answer LangChain asks whether anything traces: up to five variables of the environment, each through a function, the run
    // of LangSmith around it and the hooks. The last two are in the same storage. This asks for all of it once
    file: "@langchain/core/dist/singletons/async_local_storage/context.js",
    from: `export { _getConfigureHooks, getContextVariable, registerConfigureHook, setContextVariable };`,
    to: `const isSet = (value) => value !== void 0 && value !== "";
/** True when neither the run around this, nor the environment, nor a hook asks for tracing. Verbose is asked for apart */
function nothingTraces() {
	const store = globalThis[TRACING_ALS_KEY]?.getStore();
	if (store !== void 0 && store !== null) {
		const { tracingEnabled } = store;
		if (tracingEnabled !== void 0 && tracingEnabled !== null) {
			if (tracingEnabled) return false;
		} else if (environmentTraces()) return false;
		const hooks = store[_CONTEXT_VARIABLES_KEY]?.[LC_CONFIGURE_HOOKS_KEY];
		return !hooks || !(hooks.length > 0);
	}
	return !environmentTraces();
}
function environmentTraces() {
	if (typeof process === "undefined") return isTracingEnabled();
	const { env } = process;
	return env !== void 0 && env !== null && (env.LANGSMITH_TRACING_V2 === "true" || env.LANGCHAIN_TRACING_V2 === "true" || env.LANGSMITH_TRACING === "true" || env.LANGCHAIN_TRACING === "true");
}
/** True when CallbackManager._configureSync without handlers has nothing to make */
function nothingListens() {
	if (typeof process === "undefined" || process.env === void 0 || process.env === null) return false;
	return process.env.LANGCHAIN_VERBOSE !== "true" && !isSet(process.env.LANGCHAIN_TRACING) && nothingTraces();
}
export { _getConfigureHooks, getContextVariable, nothingListens, nothingTraces, registerConfigureHook, setContextVariable };`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/singletons/async_local_storage/context.js",
    from: `import { _CONTEXT_VARIABLES_KEY, getGlobalAsyncLocalStorageInstance } from "./globals.js";`,
    to: `import { TRACING_ALS_KEY, _CONTEXT_VARIABLES_KEY, getGlobalAsyncLocalStorageInstance } from "./globals.js";
import { isTracingEnabled } from "../../utils/callbacks.js";`,
  },
  {
    // Uses the change above: without handlers there is a manager only when something asks for one
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `		let callbackManager;
		if (inheritableHandlers || localHandlers) {
			if (Array.isArray(inheritableHandlers) || !inheritableHandlers) {`,
    to: `		if (!inheritableHandlers && !localHandlers && !options?.verbose && nothingListens()) return;
		let callbackManager;
		if (inheritableHandlers || localHandlers) {
			if (Array.isArray(inheritableHandlers) || !inheritableHandlers) {`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/callbacks/manager.js",
    from: `import { _getConfigureHooks, getContextVariable } from "../singletons/async_local_storage/context.js";`,
    to: `import { _getConfigureHooks, getContextVariable, nothingListens } from "../singletons/async_local_storage/context.js";`,
  },
  {
    // Uses the change above
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `	if ((LangChainTracer.getTraceableRunTree()?.tracingEnabled ?? isTracingEnabled()) || _getConfigureHooks().length > 0) return false;
	return true;`,
    to: `	return nothingTraces();`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `import { LangChainTracer } from "../../tracers/tracer_langchain.js";
import { isTracingEnabled } from "../../utils/callbacks.js";
import { _getConfigureHooks } from "./context.js";`,
    to: `import { nothingTraces } from "./context.js";`,
  },
  {
    // Fifteen times per answer: read at once instead of through two functions
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `		return this.getInstance().getStore()?.extra?.[LC_CHILD_KEY];`,
    to: `		return globalThis[TRACING_ALS_KEY]?.getStore()?.extra?.[LC_CHILD_KEY];`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `import { _CONTEXT_VARIABLES_KEY, getGlobalAsyncLocalStorageInstance,`,
    to: `import { TRACING_ALS_KEY, _CONTEXT_VARIABLES_KEY, getGlobalAsyncLocalStorageInstance,`,
  },
  {
    // Eighteen times per answer: the same questions in one function
    file: "@langchain/langgraph/dist/constants.js",
    from: `	if (typeof x !== "object") return false;
	if (x === null || x === void 0) return false;
	if (!isPlainObject(x) && "lg_name" in x && x.lg_name === "Command") return true;
	return false;`,
    to: `	if (typeof x !== "object" || x === null) return false;
	const prototype = Object.getPrototypeOf(x);
	return prototype !== Object.prototype && prototype !== null && "lg_name" in x && x.lg_name === "Command";`,
  },
  {
    // The random part of an id is made once: the time and the count within a millisecond already differ. When the clock goes back, a new one is made
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `crypto.randomUUID().slice(24)}\`;`,
    to: `randomPart}\`;`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `	let msecs = Date.now();
	if (msecs <= lastMsecs) {
`,
    to: `	let msecs = Date.now();
	if (randomPart === "" || msecs < lastMsecs) randomPart = crypto.randomUUID().slice(24);
	if (msecs <= lastMsecs) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `let lastHighBits = -1;
`,
    to: `let randomPart = "";
let lastHighBits = -1;
`,
  },
  {
    // The first step of a graph only writes the input to the state. When nothing can come in between (see writesNow in _runLoop), its writes are
    // made while the step is prepared: no settings, signals, retries and promises for it. The runner hands them in as before
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	for (const name of candidateNodes(checkpoint, processes, indexedExtra)) {
		const task = _prepareSingleTask([PULL, name], checkpoint, pendingWrites, processes, channels, config, forExecution, indexedExtra);`,
    to: `	const names = candidateNodes(checkpoint, processes, indexedExtra);
	const writesNow = extra.writesNow === true && extra.manager === void 0 && forExecution && names.length === 1 && !tasksChannel?.isAvailable();
	for (const name of names) {
		const task = _prepareSingleTask([PULL, name], checkpoint, pendingWrites, processes, channels, config, forExecution, indexedExtra, writesNow);`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _prepareSingleTask(taskPath, checkpoint, pendingWrites, processes, channels, config, forExecution, extra) {`,
    to: `/** The writes of a hidden node that only writes, or nothing when it has to run */
function writesOf(proc, input, processes) {
	if (!proc.tags?.includes("langsmith:hidden") || proc.timeout !== void 0 || proc.cachePolicy) return;
	const writers = proc.onlyWriters();
	if (writers === void 0) return;
	const writes = [];
	const config = { configurable: { [CONFIG_KEY_SEND]: (items) => _localWrite((checked) => {
		for (const item of checked) writes.push(item);
	}, processes, items) } };
	try {
		for (const writer of writers) if (writer.runNow === void 0 || !writer.runNow(input, config)) return;
	} catch {
		return;
	}
	return writes;
}
function _prepareSingleTask(taskPath, checkpoint, pendingWrites, processes, channels, config, forExecution, extra, writesNow = false) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `			const taskCheckpointNamespace = \`\${checkpointNamespace}:\${taskId}\`;
			let metadata = {
				langgraph_step: step,
				langgraph_node: name,
				langgraph_triggers: [trigger],`,
    to: `			if (writesNow) {
				const made = writesOf(proc, val, processes);
				if (made !== void 0) return {
					name,
					input: val,
					proc: proc.getNode(),
					subgraphs: proc.subgraphs,
					writes: [],
					made,
					config: { tags: proc.tags },
					triggers: [trigger],
					retry_policy: proc.retryPolicy,
					cache_key: void 0,
					id: taskId,
					path: taskPath,
					writers: proc.getWriters(),
					timeout: void 0
				};
			}
			const taskCheckpointNamespace = \`\${checkpointNamespace}:\${taskId}\`;
			let metadata = {
				langgraph_step: step,
				langgraph_node: name,
				langgraph_triggers: [trigger],`,
  },
  {
    // Used by the change above: the writers of a node that has nothing else
    file: "@langchain/langgraph/dist/pregel/read.js",
    from: `	getNode() {
		const made`,
    to: `	onlyWriters() {
		if (this.bound !== defaultRunnableBound) return;
		const writers = this.getWriters();
		return writers.length === 0 ? void 0 : writers;
	}
	getNode() {
		const made`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		const { inputKeys = [] } = params;
		if (this.status !== "pending")`,
    to: `		const { inputKeys = [], writesNow = false } = params;
		if (this.status !== "pending")`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			randomTaskIds: !this.checkpointer && !this.config.configurable?.["__pregel_checkpointer"]
		});`,
    to: `			randomTaskIds: !this.checkpointer && !this.config.configurable?.["__pregel_checkpointer"],
			writesNow
		});`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			this._outputCachedWrites(taskList);
			return this.tick({ inputKeys });`,
    to: `			this._outputCachedWrites(taskList);
			return this.tick({ inputKeys, writesNow });`,
  },
  {
    // Used by the change above: what tick does for a task that has nothing left to run
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `	async tick(options = {}) {`,
    to: `	handInMade() {
		const tasks = Object.values(this.loop.tasks);
		if (tasks.length !== 1 || tasks[0].made === void 0) return false;
		const [task] = tasks;
		this._initializeAbortSignals({ exceptionSignal: new AbortController().signal });
		task.writes = task.made;
		task.made = void 0;
		this._commit(task);
		return true;
	}
	async tick(options = {}) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `			while (await loop.tick({ inputKeys: this.inputChannels })) {`,
    to: `			const writesNow = !loop.waits && !debug && !this.stepTimeout && loop.cache === void 0 && (config.maxConcurrency === void 0 || config.maxConcurrency > 0);
			while (await loop.tick({ inputKeys: this.inputChannels, writesNow })) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `				if (debug) printStepTasks(loop.step, Object.values(loop.tasks));
				await runner.tick({`,
    to: `				if (debug) printStepTasks(loop.step, Object.values(loop.tasks));
				if (writesNow && runner.handInMade()) continue;
				await runner.tick({`,
  },
  {
    // A sequence that is the only task of a graph and has no callback manager waits for its steps only, not also for managers that are not there
    file: "@langchain/core/dist/runnables/base.js",
    from: `		const callbackManager_ = await getCallbackManagerForConfig(config);
		const isUnread = callbackManager_?.constructor === CallbackManager && callbackManager_.handlers.every((handler) => handler.ignoreChain);
		const runManager = await callbackManager_?.handleChainStart(isUnread ? void 0 : this.toJSON(), _coerceToDict(input, "input"), config.runId, void 0, void 0, void 0, config?.runName, void 0, this._runExtra);
		delete config.runId;
		let nextStepInput = input;
		let finalOutput;
		try {
			const initialSteps = [this.first, ...this.middle];
			for (let i = 0; i < initialSteps.length; i += 1) {
				if (initialSteps[i].runNow`,
    to: `		const ownManager = getCallbackManagerForConfig(config);
		const isQuiet = ownManager === void 0 && config.signal?.[ALONE] === true;
		const callbackManager_ = isQuiet ? void 0 : await ownManager;
		const isUnread = callbackManager_?.constructor === CallbackManager && callbackManager_.handlers.every((handler) => handler.ignoreChain);
		const runManager = isQuiet ? void 0 : await callbackManager_?.handleChainStart(isUnread ? void 0 : this.toJSON(), _coerceToDict(input, "input"), config.runId, void 0, void 0, void 0, config?.runName, void 0, this._runExtra);
		delete config.runId;
		let nextStepInput = input;
		let finalOutput;
		try {
			const initialSteps = [this.first, ...this.middle];
			for (let i = 0; i < initialSteps.length; i += 1) {
				if (initialSteps[i].runNow`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `			else finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(this.last, config, nextStepInput, runManager) ? config : runManager === void 0 ? copyOwnConfig(config) : patchConfig(config, { callbacks: runManager?.getChild(this.omitSequenceTags ? void 0 : \`seq:step:\${this.steps.length}\`) }));
		} catch (e) {
			await runManager?.handleChainError(e);
			throw e;
		}
		await runManager`,
    to: `			else finalOutput = await this.last.invoke(nextStepInput, usesOnlySend(this.last, config, nextStepInput, runManager) ? config : runManager === void 0 ? copyOwnConfig(config) : patchConfig(config, { callbacks: runManager?.getChild(this.omitSequenceTags ? void 0 : \`seq:step:\${this.steps.length}\`) }));
		} catch (e) {
			await runManager?.handleChainError(e);
			throw e;
		}
		if (!isQuiet || config.signal[ALONE] !== true) await runManager`,
  },
  {
    // The only task of a step: one promise for its end instead of three
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `		const started = alone ? await this._executeOnlyTask(pendingTasks[0], signals.composedAbortSignal, retryPolicy, settle) : void 0;`,
    to: `		let started;
		if (alone) {
			started = this._startOnlyTask(pendingTasks[0], signals.composedAbortSignal, retryPolicy);
			const settled = await started.settled;
			if (settled !== PROMISE_ADDED_SYMBOL && settled.error === void 0) {
				settle(settled);
				started.executingTasksMap.delete(pendingTasks[0].id);
				if (started.executingTasksMap.size === 0) started = void 0;
			}
		}`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `	async _executeOnlyTask(task, signal, retryPolicy, settle) {`,
    to: `	_startOnlyTask(task, signal, retryPolicy) {`,
  },
  {
    // Used by the change above. A task that starts another one is no longer alone, from the moment it asks for it
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `			barrier: void 0,
			retryPolicy,
			scheduleTask: async (task, writeIdx, call) => this.loop.acceptPush(task, writeIdx, call)
		};
		signal[ALONE] = true;`,
    to: `			barrier: void 0,
			settled: void 0,
			retryPolicy,
			scheduleTask: async (task, writeIdx, call) => {
				signal[ALONE] = false;
				return this.loop.acceptPush(task, writeIdx, call);
			}
		};
		signal[ALONE] = true;`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `		const settled = await new Promise((resolve) => {`,
    to: `		started.settled = new Promise((resolve) => {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `			const running = _runWithRetry(task, retryPolicy, { [CONFIG_KEY_CALL]: call?.bind(started, this, task) }, signal).catch((error) => {
				return {
					task,
					error,
					signalAborted: signal?.aborted
				};
			});
			executingTasksMap.set(task.id, running);
			running.then(resolve);
		});
		if (settled === PROMISE_ADDED_SYMBOL || settled.error !== void 0) return started;
		settle(settled);
		executingTasksMap.delete(task.id);
		return executingTasksMap.size > 0 ? started : void 0;
	}`,
    to: `			executingTasksMap.set(task.id, _runWithRetry(task, retryPolicy, { [CONFIG_KEY_CALL]: call?.bind(started, this, task) }, signal).then((settled) => {
				resolve(settled);
				return settled;
			}, (error) => {
				const settled = {
					task,
					error,
					signalAborted: signal?.aborted
				};
				resolve(settled);
				return settled;
			}));
		});
		return started;
	}`,
  },
  {
    // The usual step of a graph that nobody watches, without a promise. Returns nothing, and changes nothing, when tick has to do it
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	/**
	* Execute a single iteration of the Pregel loop.`,
    to: `	tickNow(params) {
		if (this.waits || this.input !== INPUT_DONE || this.status !== "pending" || this.toInterrupt.length > 0 || this.store || this.checkpointer || this.cache || this.hasDeltaChannels || this._exitDeltaWrites !== void 0 || this._resumeLoadedWrites.length > 0 || this.durability === "sync" || this.skipDoneTasks && this.checkpointPendingWrites.some(([, c]) => c === "__error_source_node__") || this.stream.modes.has("tasks") || this.stream.modes.has("debug") || this.stream.modes.has("checkpoints")) return;
		const finished = Object.values(this.tasks);
		if (!finished.every((task) => task.writes.length > 0)) return;
		const writes = finished.length === 1 ? finished[0].writes : finished.flatMap((t) => t.writes);
		this.updatedChannels = _applyWrites(this.checkpoint, this.channels, finished, this.checkpointerGetNextVersion, this.triggerToNodes);
		const valuesOutput = outputValues(this.outputKeys, writes, this.channels);
		this.checkpointPendingWrites = [];
		this._putCheckpoint({ source: "loop" });
		this._emitValuesWithCheckpointMeta(valuesOutput);
		if (shouldInterrupt(this.checkpoint, this.interruptAfter, finished)) {
			this.status = "interrupt_after";
			throw new GraphInterrupt();
		}
		if (this.config.configurable?.["__pregel_resuming"] !== void 0) delete this.config.configurable?.[CONFIG_KEY_RESUMING];
		if (this.step > this.stop) {
			this.status = "out_of_steps";
			return false;
		}
		this.tasks = _prepareNextTasks(this.checkpoint, this.checkpointPendingWrites, this.nodes, this.channels, this.config, true, {
			step: this.step,
			checkpointer: this.checkpointer,
			manager: this.manager,
			store: this.store,
			stream: this.stream,
			triggerToNodes: this.triggerToNodes,
			updatedChannels: this.updatedChannels,
			randomTaskIds: !this.config.configurable?.["__pregel_checkpointer"],
			writesNow: params.writesNow
		});
		const taskList = Object.values(this.tasks);
		if (taskList.length === 0) {
			this.status = "done";
			return false;
		}
		if (taskList.every((task) => task.writes.length > 0)) {
			this._outputCachedWrites(taskList);
			return;
		}
		if (shouldInterrupt(this.checkpoint, this.interruptBefore, taskList)) {
			this.status = "interrupt_before";
			throw new GraphInterrupt();
		}
		if (this.control != null && this.control.drainRequested) {
			this.status = "draining";
			return false;
		}
		this._outputCachedWrites(taskList);
		return true;
	}
	/**
	* Execute a single iteration of the Pregel loop.`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `			while (await loop.tick({ inputKeys: this.inputChannels, writesNow })) {`,
    to: `			const step = {
				inputKeys: this.inputChannels,
				writesNow
			};
			while (loop.tickNow(step) ?? await loop.tick(step)) {`,
  },
  {
    // A node that is the only task of its step, without callbacks, is called without a promise around it (the mark comes from runner.js)
    file: "langchain/dist/agents/RunnableCallable.js",
    from: `		const returnValue = await AsyncLocalStorageProviderSingleton.runWithConfig(mergedConfig, async () => this.func(input, mergedConfig));`,
    to: `		const returnValue = await AsyncLocalStorageProviderSingleton.runWithConfig(mergedConfig, mergedConfig?.signal?.[ALONE] === true && mergedConfig.callbacks === void 0 ? () => this.func(input, mergedConfig) : async () => this.func(input, mergedConfig));`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/RunnableCallable.js",
    from: `// src/agents/RunnableCallable.ts`,
    to: `// src/agents/RunnableCallable.ts
const ALONE = Symbol.for("langgraph.alone");`,
  },
  {
    // Used by the agent node below
    file: "langchain/dist/agents/utils.js",
    from: `export { `,
    to: `export { _simpleBindTools, `,
  },
  {
    // The same mark: the model, the format of the answer and the bound tools are there already, so nothing waits for them
    file: "langchain/dist/agents/nodes/AgentNode.js",
    from: `		const model = await this.#deriveModel();
		const lgConfig = config;`,
    to: `		const isAlone = config?.signal?.[Symbol.for("langgraph.alone")] === true && config.callbacks === void 0;
		const derived = this.#deriveModel();
		const model = isAlone && typeof derived.then !== "function" ? derived : await derived;
		const lgConfig = config;`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/nodes/AgentNode.js",
    from: `			const structuredResponseFormat = await this.#getResponseFormat(request.model, request.responseFormat);
			const modelWithTools = await this.#bindTools(request.model, request, structuredResponseFormat);`,
    to: `			const isPlain = isAlone && !(request.responseFormat === void 0 ? this.#options.responseFormat : request.responseFormat);
			const structuredResponseFormat = isPlain ? void 0 : await this.#getResponseFormat(request.model, request.responseFormat);
			const modelWithTools = (isPlain ? this.#bindToolsNow(request) : void 0) ?? await this.#bindTools(request.model, request, structuredResponseFormat);`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/nodes/AgentNode.js",
    from: `	async #bindTools(model, preparedOptions, structuredResponseFormat) {`,
    to: `	/** What #bindTools gives without a format for the answer, or nothing for a model that cannot do it at once */
	#bindToolsNow(request) {
		const bound = _simpleBindTools(request.model, [...request.tools ?? this.#options.toolClasses], {
			...request.modelSettings,
			tool_choice: request.toolChoice || void 0
		});
		return bound && this.#options.includeAgentName === "inline" ? withAgentName(bound, this.#options.includeAgentName) : bound;
	}
	async #bindTools(model, preparedOptions, structuredResponseFormat) {`,
  },
  {
    // Without a callback manager and a checkpointer there is nothing to wait for
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const runManager = await (await CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata, void 0, callbackManagerOptions))?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), runId, void 0, void 0, void 0, config?.runName ?? this.getName());
		const dispatchGraphCallbacks = getGraphCallbackDispatcher(runManager);
		const channelSpecs = getOnlyChannels(this.channels);
		let loop;
		let loopError;
		try {
			loop = await PregelLoop.initialize({
				input: validInput,
				config,
				checkpointer,
				nodes: this.nodes,
				channelSpecs,
				outputKeys,
				streamKeys: this.streamChannelsAsIs,
				store,
				cache,
				stream,
				interruptAfter,
				interruptBefore,
				manager: runManager,
				hasGraphCallbacks: dispatchGraphCallbacks !== void 0,`,
    to: `		const ownManager = CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata, void 0, callbackManagerOptions);
		const runManager = ownManager === void 0 && !checkpointer ? void 0 : await (await ownManager)?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), runId, void 0, void 0, void 0, config?.runName ?? this.getName());
		const dispatchGraphCallbacks = getGraphCallbackDispatcher(runManager);
		const channelSpecs = getOnlyChannels(this.channels);
		let loop;
		let loopError;
		try {
			loop = await PregelLoop.initialize({
				input: validInput,
				config,
				checkpointer,
				nodes: this.nodes,
				channelSpecs,
				outputKeys,
				streamKeys: this.streamChannelsAsIs,
				store,
				cache,
				stream,
				interruptAfter,
				interruptBefore,
				manager: runManager,
				hasGraphCallbacks: dispatchGraphCallbacks !== void 0,`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/nodes/AgentNode.js",
    from: `import { bindTools, hasToolCalls,`,
    to: `import { _simpleBindTools, bindTools, hasToolCalls,`,
  },
  {
    // Used by the change below
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `import { LastValue } from "../channels/last_value.js";`,
    to: `import { LastValue } from "../channels/last_value.js";
import { EphemeralValue } from "../channels/ephemeral_value.js";
import { Topic } from "../channels/topic.js";
import { UntrackedValueChannel } from "../channels/untracked_value.js";`,
  },
  {
    // Versions of channels say what a checkpoint has seen. Without one, and when each node has one trigger, the channels updated by a step say as much
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function _applyWrites(checkpoint, channels, tasks, getNextVersion, triggerToNodes) {`,
    to: `/** The channels of a graph whose steps need no versions, or undefined: nobody interrupts it, and a node runs exactly when its only trigger was updated */
function stepsWithoutVersions(channels, processes, interruptBefore, interruptAfter) {
	if (!Array.isArray(interruptBefore) || interruptBefore.length > 0 || !Array.isArray(interruptAfter) || interruptAfter.length > 0) return;
	for (const proc of Object.values(processes)) if (proc.triggers.length > 1 || proc.errorHandlerNode !== void 0 || proc.isErrorHandler) return;
	const cleared = /* @__PURE__ */ new Set();
	const others = [];
	const open = [];
	for (const [name, channel] of Object.entries(channels)) {
		if (channel.finish !== BaseChannel.prototype.finish || channel.consume !== BaseChannel.prototype.consume) return;
		const update = channel.update;
		if (update === LastValue.prototype.update || update === BinaryOperatorAggregate.prototype.update || update === UntrackedValueChannel.prototype.update) continue;
		if (update === EphemeralValue.prototype.update || update === Topic.prototype.update && !channel.accumulate) {
			cleared.add(name);
			if (channel.isAvailable()) open.push(name);
		} else others.push(name);
	}
	return {
		cleared,
		others,
		open
	};
}
/** As _applyWrites, for a graph with stepsWithoutVersions. Only the channels that the last step opened can be open */
function _applyWritesWithoutVersions(channels, tasks, steps) {
	if (tasks.length !== 1) sortTasks(tasks);
	const updatedChannels = /* @__PURE__ */ new Set();
	const names = [];
	const values = [];
	for (const task of tasks) for (const [chan, val] of task.writes) {
		if (IGNORE.has(chan) || !(chan in channels)) continue;
		const at = names.indexOf(chan);
		if (at < 0) {
			names.push(chan);
			values.push([val]);
		} else values[at].push(val);
	}
	for (let i = 0; i < names.length; i += 1) {
		const channel = channels[names[i]];
		if (updateChannel(channel, names[i], values[i]) && channel.isAvailable()) updatedChannels.add(names[i]);
	}
	if (tasks.some((task) => task.triggers.length > 0)) {
		for (const chan of steps.open) if (!updatedChannels.has(chan)) channels[chan].update([]);
		for (const chan of steps.others) {
			const channel = channels[chan];
			if (channel.isAvailable() && !updatedChannels.has(chan) && channel.update([]) && channel.isAvailable()) updatedChannels.add(chan);
		}
		steps.open = names.filter((chan) => steps.cleared.has(chan));
	} else for (const chan of names) if (steps.cleared.has(chan) && !steps.open.includes(chan)) steps.open.push(chan);
	return updatedChannels;
}
function sortTasks(tasks) {
	const sortKeys = /* @__PURE__ */ new Map();
	for (const task of tasks) sortKeys.set(task, writesSortKey(taskPathStr(task.path)));
	tasks.sort((a, b) => compareWritesSortKeys(sortKeys.get(a), sortKeys.get(b)));
}
function updateChannel(channel, chan, vals) {
	try {
		return channel.update(vals);
	} catch (e) {
		if (e.name === InvalidUpdateError.unminifiable_name) {
			const wrappedError = new InvalidUpdateError(\`Invalid update for channel "\${chan}" with values \${JSON.stringify(vals)}: \${e.message}\`);
			wrappedError.lc_error_code = e.lc_error_code;
			throw wrappedError;
		} else throw e;
	}
}
function _applyWrites(checkpoint, channels, tasks, getNextVersion, triggerToNodes) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	if (tasks.length !== 1) {
		const sortKeys = /* @__PURE__ */ new Map();
		for (const task of tasks) sortKeys.set(task, writesSortKey(taskPathStr(task.path)));
		tasks.sort((a, b) => compareWritesSortKeys(sortKeys.get(a), sortKeys.get(b)));
	}
	const onlyChannels`,
    to: `	if (tasks.length !== 1) sortTasks(tasks);
	const onlyChannels`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		let updated;
		try {
			updated = channel.update(vals);
		} catch (e) {
			if (e.name === InvalidUpdateError.unminifiable_name) {
				const wrappedError = new InvalidUpdateError(\`Invalid update for channel "\${chan}" with values \${JSON.stringify(vals)}: \${e.message}\`);
				wrappedError.lc_error_code = e.lc_error_code;
				throw wrappedError;
			} else throw e;
		}
`,
    to: `		const updated = updateChannel(channel, chan, vals);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `		const nullVersion = getNullChannelVersion(checkpoint.channel_versions);
		if (nullVersion === void 0) return;
		const seen = checkpoint.versions_seen[name] ?? {};
		const trigger = proc.triggers.find((chan) => {`,
    to: `		const nullVersion = extra.withoutVersions === true ? null : getNullChannelVersion(checkpoint.channel_versions);
		if (nullVersion === void 0) return;
		const seen = checkpoint.versions_seen[name] ?? {};
		const trigger = extra.withoutVersions === true ? channels[proc.triggers[0]].isAvailable() ? proc.triggers[0] : void 0 : proc.triggers.find((chan) => {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `export { _applyWrites, `,
    to: `export { _applyWrites, _applyWritesWithoutVersions, stepsWithoutVersions, `,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `import { _applyWrites, `,
    to: `import { _applyWrites, _applyWritesWithoutVersions, stepsWithoutVersions, `,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		const writes = finished.length === 1 ? finished[0].writes : finished.flatMap((t) => t.writes);
		this.updatedChannels = _applyWrites(this.checkpoint, this.channels, finished, this.checkpointerGetNextVersion, this.triggerToNodes);
		const valuesOutput = outputValues(this.outputKeys, writes, this.channels);
		this.checkpointPendingWrites = [];`,
    to: `		const writes = finished.length === 1 ? finished[0].writes : finished.flatMap((t) => t.writes);
		if (this.plainSteps === void 0) this.plainSteps = this.updatedChannels != null && this.triggerToNodes != null && !this.config.configurable?.["__pregel_checkpointer"] && stepsWithoutVersions(this.channels, this.nodes, this.interruptBefore, this.interruptAfter) || null;
		const plain = this.plainSteps !== null;
		this.updatedChannels = plain ? _applyWritesWithoutVersions(this.channels, finished, this.plainSteps) : _applyWrites(this.checkpoint, this.channels, finished, this.checkpointerGetNextVersion, this.triggerToNodes);
		const valuesOutput = outputValues(this.outputKeys, writes, this.channels);
		this.checkpointPendingWrites = [];`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		if (shouldInterrupt(this.checkpoint, this.interruptAfter, finished)) {
			this.status = "interrupt_after";`,
    to: `		if (!plain && shouldInterrupt(this.checkpoint, this.interruptAfter, finished)) {
			this.status = "interrupt_after";`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `			randomTaskIds: !this.config.configurable?.["__pregel_checkpointer"],
			writesNow: params.writesNow
		});`,
    to: `			randomTaskIds: !this.config.configurable?.["__pregel_checkpointer"],
			writesNow: params.writesNow,
			withoutVersions: plain
		});`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		if (shouldInterrupt(this.checkpoint, this.interruptBefore, taskList)) {
			this.status = "interrupt_before";
			throw new GraphInterrupt();
		}
		if (this.control != null && this.control.drainRequested) {
			this.status = "draining";
			return false;
		}
		this._outputCachedWrites(taskList);
		return true;
	}`,
    to: `		if (!plain && shouldInterrupt(this.checkpoint, this.interruptBefore, taskList)) {
			this.status = "interrupt_before";
			throw new GraphInterrupt();
		}
		if (this.control != null && this.control.drainRequested) {
			this.status = "draining";
			return false;
		}
		if (!plain) this._outputCachedWrites(taskList);
		return true;
	}`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	updatedChannels;
`,
    to: `	updatedChannels;
	/** See stepsWithoutVersions: undefined before the first step, null for a graph that needs versions */
	plainSteps;
`,
  },
  {
    // Used by the change above: what such a graph has does not change during a run
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		if (this.waits || this.input !== INPUT_DONE ||`,
    to: `		if (this.plainSteps != null ? this.status !== "pending" : this.waits || this.input !== INPUT_DONE ||`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `	const indexedExtra = extra.pendingWritesIndex ? extra : {`,
    to: `	if (extra.withoutVersions === true) extra.pendingWritesIndex = _indexPendingWrites(pendingWrites);
	const indexedExtra = extra.pendingWritesIndex ? extra : {`,
  },
  {
    // A node that runs alone gets the settings that LangGraph made for it, without a copy at each layer in between
    file: "@langchain/core/dist/runnables/base.js",
    from: `import { getAbortSignalError, raceWithSignal } from "../utils/signal.js";`,
    to: `import { getAbortSignalError, raceWithSignal } from "../utils/signal.js";
import { nothingListens } from "../singletons/async_local_storage/context.js";`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/runnables/base.js",
    from: `	async invoke(input, options) {
		const config = ensureConfig(options);
		const ownManager = getCallbackManagerForConfig(config);
		const isQuiet`,
    to: `	/** Whether invokeWhole does the same as invoke */
	takesWhole() {
		return this.invoke === RunnableSequence.prototype.invoke && this.first.takesWhole?.() === true && this.first.runWhole !== void 0 && nothingListens();
	}
	/**
	* As invoke, for the only task of a step of LangGraph, which nobody listens to
	* @param own - Complete settings, for the first step alone
	* @param shared - The settings that the direct writers read
	* @param complete - Makes the settings for the steps that need more
	*/
	async invokeWhole(input, own, shared, complete) {
		const signal = own.signal;
		let value = await raceWithSignal(this.first.runWhole(input, own), signal);
		let config;
		for (let i = 0; i <= this.middle.length; i += 1) {
			const isLast = i === this.middle.length;
			const step = isLast ? this.last : this.middle[i];
			if (isLast && signal.aborted) throw getAbortSignalError(signal);
			if (step.runNow !== void 0 && signal[ALONE] === true && !signal.aborted && !Runnable.isRunnable(value) && step.runNow(value, shared)) continue;
			config ??= complete();
			const promise = step.invoke(value, usesOnlySend(step, config, value) ? config : copyOwnConfig(config));
			value = isLast ? await promise : await raceWithSignal(promise, signal);
		}
		if (signal[ALONE] !== true) await void 0;
		return value;
	}
	async invoke(input, options) {
		const config = ensureConfig(options);
		const ownManager = getCallbackManagerForConfig(config);
		const isQuiet`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/singletons/async_local_storage/index.js",
    from: `	runWithConfig(config, callback, avoidCreatingRootRunTree) {`,
    to: `	/** As runWithConfig, when nothing listens and the settings have no callbacks */
	runWhole(config, callback) {
		const storage = this.getInstance();
		const previousValue = storage.getStore();
		if (!placeholderIsReady) preparePlaceholder();
		const runTree = new PlaceholderRunTree(config);
		if (previousValue !== void 0 && previousValue[_CONTEXT_VARIABLES_KEY] !== void 0) runTree[_CONTEXT_VARIABLES_KEY] = previousValue[_CONTEXT_VARIABLES_KEY];
		return storage.run(runTree, callback);
	}
	runWithConfig(config, callback, avoidCreatingRootRunTree) {`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/RunnableCallable.js",
    from: `	async invoke(input, options) {
		const mergedConfig`,
    to: `	/** Whether runWhole does the same as invoke */
	takesWhole() {
		return this.config === void 0 && this.invoke === RunnableCallable.prototype.invoke;
	}
	/** As invoke, with complete settings made for this call, when nothing listens */
	async runWhole(input, config) {
		const returnValue = await AsyncLocalStorageProviderSingleton.runWhole(config, () => this.func(input, config));
		if (Runnable.isRunnable(returnValue) && this.recurse) return await AsyncLocalStorageProviderSingleton.runWithConfig(config, async () => returnValue.invoke(input, config));
		this.#state = returnValue;
		return returnValue;
	}
	async invoke(input, options) {
		const mergedConfig`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `function taskSettings(config, options, patch, executionInfo) {
	const values = Object.values(config);
	if (patch.callbacks !== void 0 || values.includes(void 0) || values.includes(null) || typeof config.recursionLimit !== "number" || config.timeout !== void 0 || !Array.isArray(config.tags) || typeof config.configurable?.model === "string" || AsyncLocalStorageProviderSingleton.getRunnableConfig() !== void 0) return {`,
    to: `/** Whether the settings of a task are complete once they are put together: no callbacks, nothing missing, nothing to work out */
function isWhole(config, manager) {
	if (manager !== void 0 && manager !== null) return false;
	const values = Object.values(config);
	return !(values.includes(void 0) || values.includes(null) || typeof config.recursionLimit !== "number" || config.timeout !== void 0 || !Array.isArray(config.tags) || typeof config.configurable?.model === "string" || AsyncLocalStorageProviderSingleton.getRunnableConfig() !== void 0);
}
function taskSettings(config, options, patch, executionInfo, whole) {
	if (!whole) return {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `					subgraphs: proc.subgraphs,
					writes,
					config: taskSettings(config, {
							metadata,
							tags: proc.tags,
							...storeOf(extra.store ?? config.store)
						}, {
							runName: packet.node,`,
    to: `					subgraphs: proc.subgraphs,
					writes,
					whole,
					config: taskSettings(config, {
							metadata,
							tags: proc.tags,
							...storeOf(extra.store ?? config.store)
						}, {
							runName: packet.node,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `						subgraphs: proc.subgraphs,
						writes,
						config: taskSettings(config, {
								metadata,
								tags: proc.tags,
								...storeOf(extra.store ?? config.store)
							}, {
								runName: name,`,
    to: `						subgraphs: proc.subgraphs,
						writes,
						whole,
						config: taskSettings(config, {
								metadata,
								tags: proc.tags,
								...storeOf(extra.store ?? config.store)
							}, {
								runName: name,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `				return {
					name: packet.node,
					input: packet.args,
					proc: node,`,
    to: `				const whole = isWhole(config, manager);
				return {
					name: packet.node,
					input: packet.args,
					proc: node,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `					return {
						name,
						input: val,
						proc: node,`,
    to: `					const whole = isWhole(config, manager);
					return {
						name,
						input: val,
						proc: node,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `								checkpoint_id: void 0,
								checkpoint_ns: taskCheckpointNamespace
							}
						}, executionInfo),
					triggers,`,
    to: `								checkpoint_id: void 0,
								checkpoint_ns: taskCheckpointNamespace
							}
						}, executionInfo, whole),
					triggers,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `									checkpoint_id: void 0,
									checkpoint_ns: taskCheckpointNamespace
								}
							}, executionInfo),
						triggers: [trigger],`,
    to: `									checkpoint_id: void 0,
									checkpoint_ns: taskCheckpointNamespace
								}
							}, executionInfo, whole),
						triggers: [trigger],`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `async function _runWithRetry(pregelTask, retryPolicy, configurable, signal) {`,
    to: `const ALONE = Symbol.for("langgraph.alone");
async function _runWithRetry(pregelTask, retryPolicy, configurable, signal) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `			else result = await pregelTask.proc.invoke(pregelTask.input, config);
			break;
		} catch (e) {`,
    to: `			else if (pregelTask.whole === true && signal?.[ALONE] === true && attempts === 0 && resolvedRetryPolicy === void 0 && configurable && pregelTask.proc.invokeWhole !== void 0 && pregelTask.proc.takesWhole()) {
				const own = config;
				own.runId = void 0;
				own.tags = [...own.tags];
				own.metadata = { ...own.metadata };
				complete = () => {
					const made = patchConfigurable(pregelTask.config, configurable);
					made.signal = signal;
					made.executionInfo = own.executionInfo;
					return made;
				};
				result = await pregelTask.proc.invokeWhole(pregelTask.input, own, pregelTask.config, complete);
			} else result = await pregelTask.proc.invoke(pregelTask.input, config);
			break;
		} catch (e) {`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `			error.pregelTaskId = pregelTask.id;`,
    to: `			error.pregelTaskId = pregelTask.id;
			if (complete !== void 0) config = complete();`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `	let attempts = 0;
	let error;`,
    to: `	let attempts = 0;
	/** Makes the settings again, once a node had its own */
	let complete;
	let error;`,
  },
  {
    // The settings of a run without callbacks and with none around it: what the loops below make of them, in one go
    file: "@langchain/langgraph/dist/pregel/utils/config.js",
    from: `	const skipImplicitConfigurable = isRootLevelExplicitInvoke(configs);
	const implicitConfig = AsyncLocalStorageProviderSingleton.getRunnableConfig();
`,
    to: `	const implicitConfig = AsyncLocalStorageProviderSingleton.getRunnableConfig();
	if (implicitConfig === void 0 && configs.length === 2 && canMergeAtOnce(configs[0]) && canMergeAtOnce(configs[1])) {
		const [bound, own] = configs;
		if (bound?.tags !== void 0) empty.tags = [...bound.tags];
		if (own?.tags !== void 0) empty.tags = [...empty.tags, ...own.tags];
		empty.metadata = {
			...bound?.metadata,
			...own?.metadata
		};
		empty.configurable = {
			...bound?.configurable,
			...own?.configurable
		};
		for (const config of configs) if (config !== void 0) for (const k of Object.keys(config)) {
			if (MERGED_KEYS.has(k) || !CONFIG_KEY_SET.has(k)) continue;
			const v = config[k];
			if (v !== void 0) empty[k] = v;
		}
		empty.metadata = propagateConfigurableToMetadata(empty.configurable, empty.metadata);
		return empty;
	}
	const skipImplicitConfigurable = isRootLevelExplicitInvoke(configs);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/utils/config.js",
    from: `const DEFAULT_RECURSION_LIMIT = 25;
`,
    to: `const CONFIG_KEY_SET = new Set(CONFIG_KEYS);
const MERGED_KEYS = new Set(COPIABLE_KEYS);
const canMergeAtOnce = (config) => config === void 0 || config.callbacks === void 0 && (config.tags === void 0 || Array.isArray(config.tags));
const DEFAULT_RECURSION_LIMIT = 25;
`,
  },
  {
    // The channels of a run that starts from nothing, in one pass over those of the graph (PregelLoop.initializeNow)
    file: "@langchain/langgraph/dist/channels/base.js",
    from: `function emptyChannels(channels, checkpoint) {
`,
    to: `function newChannelsOf(channels) {
	const newChannels = {};
	for (const k in channels) {
		if (!Object.prototype.hasOwnProperty.call(channels, k)) continue;
		const value = channels[k];
		if (isBaseChannel(value)) newChannels[k] = value.fromCheckpoint(void 0);
	}
	newChannels[IS_ONLY_BASE_CHANNEL] = true;
	return newChannels;
}
function emptyChannels(channels, checkpoint) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/channels/base.js",
    from: `isBaseChannel, isDeltaChannel, isDeltaWritesVersioned, reachedSnapshotBound,`,
    to: `isBaseChannel, isDeltaChannel, isDeltaWritesVersioned, newChannelsOf, reachedSnapshotBound,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `isDeltaChannel, isDeltaWritesVersioned } from "../channels/base.js";`,
    to: `isDeltaChannel, isDeltaWritesVersioned, newChannelsOf } from "../channels/base.js";`,
  },
  {
    // A run of invoke that nothing is saved for and that runs inside no other starts from an empty checkpoint: initialize without looking
    // for a saved one, copying the empty one and waiting. Undefined when anything speaks against it.
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	static async initialize(params) {
`,
    to: `	static initializeNow(params) {
		const { config, stream } = params;
		const { configurable } = config;
		if (params.checkpointer !== void 0 || params.store || stream?.lastValues === void 0 || config.signal !== void 0) return;
		if (configurable !== void 0 && configurable !== null && (CONFIG_KEY_READ in configurable || configurable[CONFIG_KEY_STREAM] !== void 0 || configurable[CONFIG_KEY_SCRATCHPAD] !== void 0 || configurable[CONFIG_KEY_REPLAY_STATE] !== void 0 || configurable.checkpoint_ns !== void 0 || configurable.checkpoint_id !== void 0 || configurable[CONFIG_KEY_CHECKPOINT_MAP] !== void 0)) return;
		const channels = newChannelsOf(params.channelSpecs);
		return new PregelLoop({
			input: params.input,
			config,
			checkpointer: void 0,
			checkpoint: emptyCheckpoint(),
			checkpointMetadata: {
				source: "input",
				step: -2,
				parents: {}
			},
			checkpointConfig: {
				...config,
				configurable: {
					checkpoint_ns: "",
					...configurable
				}
			},
			prevCheckpointConfig: void 0,
			checkpointNamespace: checkpointNamespaceFromNs(void 0),
			channels,
			isNested: false,
			inputRunId: configurable?.run_id,
			resumeAtHead: false,
			addressedCheckpointSuperseded: false,
			manager: params.manager,
			hasGraphCallbacks: params.hasGraphCallbacks,
			addressed: false,
			step: -1,
			stop: config.recursionLimit ?? DEFAULT_LOOP_LIMIT,
			checkpointPreviousVersions: {},
			checkpointPendingWrites: [],
			outputKeys: params.outputKeys ?? [],
			streamKeys: params.streamKeys ?? [],
			nodes: params.nodes,
			stream,
			store: void 0,
			cache: params.cache,
			interruptAfter: params.interruptAfter,
			interruptBefore: params.interruptBefore,
			durability: params.durability,
			debug: params.debug,
			triggerToNodes: params.triggerToNodes,
			hasPersistedParent: false,
			loadedLatest: false,
			deltaWritesVersioned: Object.values(channels).some(isDeltaChannel)
		});
	}
	static async initialize(params) {
`,
  },
  {
    // The first step of such a run with an ordinary input: there is nothing to resume, to replay or to apply before it, and no task yet
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	async _first(inputKeys) {
		const { configurable } = this.config;
		const inputIsCommand = isCommand(this.input);
`,
    to: `	_firstOfNewRun(inputKeys) {
		this.skipDoneTasks = true;
		this._resumeLoadedWrites = [];
		this._reappliedTaskIds = /* @__PURE__ */ new Set();
		this._deltaChannelsForcedSnapshot = /* @__PURE__ */ new Set();
		const inputWrites = [...mapInput(inputKeys, this.input)];
		if (inputWrites.length === 0) throw new EmptyInputError(\`Received no input writes for \${JSON.stringify(inputKeys, null, 2)}\`);
		const deltaInput = ensureMessageIds(this.channels, inputWrites, this.inputRunId);
		this.updatedChannels = _applyWrites(this.checkpoint, this.channels, [{
			name: INPUT,
			writes: inputWrites,
			triggers: []
		}], this.checkpointerGetNextVersion, this.triggerToNodes);
		for (const [c, v] of deltaInput) if (_isOverwriteValue(v)) this._deltaChannelsForcedSnapshot.add(c);
		this._putCheckpoint({ source: "input" });
		this.input = INPUT_DONE;
		this.config = patchConfigurable(this.config, {
			[CONFIG_KEY_RESUMING]: this.isResuming,
			[CONFIG_KEY_REPLAY_STATE]: void 0
		});
	}
	async _first(inputKeys) {
		const { configurable } = this.config;
		const inputIsCommand = isCommand(this.input);
		if (!this.waits && !inputIsCommand && !this.addressed && this.checkpointPendingWrites.length === 0 && this.input !== INPUT_RESUMING && configurable?.[CONFIG_KEY_SCRATCHPAD] === void 0 && !(CONFIG_KEY_RESUMING in (configurable ?? {}))) return this._firstOfNewRun(inputKeys);
`,
  },
  {
    // _collect: no metadata for a tracer that is not there, and a new run starts at once (PregelLoop.initializeNow)
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `		const stream = new CollectedValues(new Set(streamMode));
		config.configurable = this._ownCheckpointConfig(config).configurable;
		config.writer ??= (chunk) => {};
		config.interrupt ??= this.userInterrupt ?? interrupt;
		if (config.serverInfo == null) {
			const serverInfo = _buildServerInfo(config);
			if (serverInfo !== void 0 || "serverInfo" in config) config.serverInfo = serverInfo;
		}
		config.control ??= new RunControl();
		const callbackManagerOptions = { tracerInheritableMetadata: _getTracingMetadataDefaults(config) };
		const ownManager = CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata, void 0, callbackManagerOptions);
		const runManager = ownManager === void 0 && !checkpointer ? void 0 : await (await ownManager)?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), runId, void 0, void 0, void 0, config?.runName ?? this.getName());
		const dispatchGraphCallbacks = getGraphCallbackDispatcher(runManager);
		const channelSpecs = getOnlyChannels(this.channels);
		let loop;
		let loopError;
		try {
			loop = await PregelLoop.initialize({
				input: validInput,
				config,
				checkpointer,
				nodes: this.nodes,
				channelSpecs,
				outputKeys,
				streamKeys: this.streamChannelsAsIs,
				store,
				cache,
				stream,
				interruptAfter,
				interruptBefore,
				manager: runManager,
				hasGraphCallbacks: dispatchGraphCallbacks !== void 0,
				debug: this.debug,
				triggerToNodes: this.triggerToNodes,
				durability
			});
`,
    to: `		const stream = new CollectedValues(new Set(streamMode));
		config.configurable = this._ownCheckpointConfig(config).configurable;
		config.writer ??= (chunk) => {};
		config.interrupt ??= this.userInterrupt ?? interrupt;
		if (config.serverInfo == null) {
			const serverInfo = _buildServerInfo(config);
			if (serverInfo !== void 0 || "serverInfo" in config) config.serverInfo = serverInfo;
		}
		config.control ??= new RunControl();
		const ownManager = !config.callbacks && nothingListens() ? void 0 : CallbackManager._configureSync(config?.callbacks, void 0, config?.tags, void 0, config?.metadata, void 0, { tracerInheritableMetadata: _getTracingMetadataDefaults(config) });
		const runManager = ownManager === void 0 && !checkpointer ? void 0 : await (await ownManager)?.handleChainStart(this.toJSON(), _coerceToDict(input, "input"), runId, void 0, void 0, void 0, config?.runName ?? this.getName());
		const dispatchGraphCallbacks = getGraphCallbackDispatcher(runManager);
		let loop;
		let loopError;
		try {
			const params = {
				input: validInput,
				config,
				checkpointer,
				nodes: this.nodes,
				channelSpecs: this.channels,
				outputKeys,
				streamKeys: this.streamChannelsAsIs,
				store,
				cache,
				stream,
				interruptAfter,
				interruptBefore,
				manager: runManager,
				hasGraphCallbacks: dispatchGraphCallbacks !== void 0,
				debug: this.debug,
				triggerToNodes: this.triggerToNodes,
				durability
			};
			loop = PregelLoop.initializeNow(params);
			if (loop === void 0) {
				params.channelSpecs = getOnlyChannels(this.channels);
				loop = await PregelLoop.initialize(params);
			}
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/index.js",
    from: `import { AsyncLocalStorageProviderSingleton } from "@langchain/core/singletons";
`,
    to: `import { AsyncLocalStorageProviderSingleton, nothingListens } from "@langchain/core/singletons";
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/singletons/index.js",
    from: `import { AsyncLocalStorageProviderSingleton, MockAsyncLocalStorage } from "./async_local_storage/index.js";
`,
    to: `import { AsyncLocalStorageProviderSingleton, MockAsyncLocalStorage } from "./async_local_storage/index.js";
import { nothingListens } from "./async_local_storage/context.js";
`,
  },
  {
    // Used by the change above
    file: "@langchain/core/dist/singletons/index.js",
    from: `export { AsyncLocalStorageProviderSingleton, MockAsyncLocalStorage, _CONTEXT_VARIABLES_KEY, singletons_exports };`,
    to: `export { AsyncLocalStorageProviderSingleton, MockAsyncLocalStorage, _CONTEXT_VARIABLES_KEY, singletons_exports, nothingListens };`,
  },
  {
    // The same ids from parts that are kept: the time changes the first 14 digits only every 0.4 ms, and the end depends on the step alone
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `		const highBits = time / 4294967296 * 1e4 & 0xfffffff;
		if (highBits !== lastHighBits) {
			lastHighBits = highBits;
			lastHigh = highBits.toString(16).padStart(7, "0");
		}
		const high = lastHigh;
		let low = (((time & 0xfffffff) * 1e4 + lastNsecs) % 4294967296).toString(16);
		if (low.length < 8) low = low.padStart(8, "0");
		const sequence = (((clockseq >>> 8 | 128) & 255) << 8 | clockseq & 255).toString(16);
		return \`\${high}\${low.slice(0, 1)}-\${low.slice(1, 5)}-6\${low.slice(5)}-\${sequence}-\${randomPart}\`;
`,
    to: `		const highBits = time / 4294967296 * 1e4 & 0xfffffff;
		const low = ((time & 0xfffffff) * 1e4 + lastNsecs) % 4294967296;
		const middle = low >>> 12;
		if (highBits !== lastHighBits || middle !== lastMiddle) {
			lastHighBits = highBits;
			lastMiddle = middle;
			const digits = middle.toString(16).padStart(5, "0");
			idStart = \`\${highBits.toString(16).padStart(7, "0")}\${digits.slice(0, 1)}-\${digits.slice(1)}-6\`;
		}
		const last = low & 4095;
		let digits = LAST_DIGITS[last];
		if (digits === "") digits = LAST_DIGITS[last] = last.toString(16).padStart(3, "0");
		if (clockseq !== lastSequence || randomPart !== lastRandomPart) {
			lastSequence = clockseq;
			lastRandomPart = randomPart;
			idEnd = \`-\${(((clockseq >>> 8 | 128) & 255) << 8 | clockseq & 255).toString(16)}-\${randomPart}\`;
		}
		return idStart + digits + idEnd;
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph-checkpoint/dist/id.js",
    from: `let lastHighBits = -1;
let lastHigh = "";
`,
    to: `let lastHighBits = -1;
let lastMiddle = -1;
let idStart = "";
let lastSequence;
let lastRandomPart;
let idEnd = "";
const LAST_DIGITS = new Array(4096).fill("");
`,
  },
  {
    // Writes to channels without messages need no ids, and without the id of a run there is nothing to derive ids from
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		const newValue = channelName === "__start__" ? inputWithMessageIds(`,
    to: `		if (runId === void 0 && channelName !== "__start__" && channel !== void 0 && channel.lc_graph_name === "BinaryOperatorAggregate") {
			if (!isMessagesStateReducer(channel.operator)) continue;
			const withIds = withStateMessageIds(value, void 0);
			if (withIds !== value) writes[i] = [channelName, withIds];
			continue;
		}
		const newValue = channelName === "__start__" ? inputWithMessageIds(`,
  },
  {
    // Real messages get their ids in place, as stateMessageWithId does, without a function and two lists for them
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	const [isOverwrite, overwriteValue] = _getOverwriteValue(value);
	const items = isOverwrite ? overwriteValue : value;
	const keepEmpty = ids === void 0;
`,
    to: `	if (ids === void 0 && Array.isArray(value)) {
		let i = 0;
		while (i < value.length && setOwnMessageId(value[i])) i += 1;
		if (i >= value.length) return value;
	}
	const [isOverwrite, overwriteValue] = _getOverwriteValue(value);
	const items = isOverwrite ? overwriteValue : value;
	const keepEmpty = ids === void 0;
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `function withStateMessageIds(value, ids) {
`,
    to: `/** False for anything but a real message, which stays as it is */
function setOwnMessageId(item) {
	if (!BaseMessage.isInstance(item)) return false;
	if (item.id == null) setMessageId(item, v4);
	return true;
}
function withStateMessageIds(value, ids) {
`,
  },
  {
    // The only task of a step has one signal: nothing to combine when the agent has none of its own
    file: "langchain/dist/agents/nodes/AgentNode.js",
    from: `			const signal = mergeAbortSignals(this.#options.signal, config.signal);
`,
    to: `			const signal = isPlain && this.#options.signal == null && !(this.#options.wrapModelCallHookMiddleware?.length > 0) ? config.signal : mergeAbortSignals(this.#options.signal, config.signal);
`,
  },
  {
    // As for the model, when this is the only tool that runs
    file: "langchain/dist/agents/nodes/ToolNode.js",
    from: `					signal: mergeAbortSignals(this.signal, config.signal)
`,
    to: `					signal: only && !this.wrapToolCall && this.signal == null && config.callbacks === void 0 && config.signal?.[ALONE] === true ? config.signal : mergeAbortSignals(this.signal, config.signal)
`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/nodes/ToolNode.js",
    from: `	async runTool(call, config, state) {
`,
    to: `	async runTool(call, config, state, only = false) {
`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/nodes/ToolNode.js",
    from: `outputs = [await this.runTool(state.lg_tool_call, config, toolState)];`,
    to: `outputs = [await this.runTool(state.lg_tool_call, config, toolState, true)];`,
  },
  {
    // Used by the change above
    file: "langchain/dist/agents/nodes/ToolNode.js",
    from: `
var ToolNode = class extends RunnableCallable {
`,
    to: `
const ALONE = Symbol.for("langgraph.alone");
var ToolNode = class extends RunnableCallable {
`,
  },
  {
    // The only task of a step in one go: its node, the writes and the routes after it, without five functions around each other. Whatever is not plain goes on in the old way
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `			started = this._startOnlyTask(pendingTasks[0], signals.composedAbortSignal, retryPolicy);
			const settled = await started.settled;
`,
    to: `			const [task] = pendingTasks;
			let settled;
			if (runsInOneGo(task, retryPolicy)) {
				const run = new OnlyRun(this, task, signals.composedAbortSignal, retryPolicy);
				let isAdded = false;
				let left = 0;
				let failed = false;
				let error;
				try {
					const value = await run.start();
					isAdded = value === PROMISE_ADDED_SYMBOL;
					if (!isAdded) {
						run.value = value;
						left = NOT_AT_ONCE;
						left = task.proc.restNow(value, task.config, run.signal);
					}
				} catch (e) {
					failed = left === NOT_AT_ONCE;
					error = e;
					run.node ??= Promise.reject(e);
				}
				if (left === -1 && !failed) settled = { task };
				else {
					started = run;
					run.goOn(left, failed, error);
					settled = isAdded ? PROMISE_ADDED_SYMBOL : await run.waited();
				}
			} else {
				started = this._startOnlyTask(task, signals.composedAbortSignal, retryPolicy);
				settled = await started.settled;
			}
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `				settle(settled);
				started.executingTasksMap.delete(pendingTasks[0].id);
				if (started.executingTasksMap.size === 0) started = void 0;
`,
    to: `				settle(settled);
				if (started !== void 0) {
					started.executingTasksMap.delete(task.id);
					if (started.executingTasksMap.size === 0) started = void 0;
				}
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `function createPromiseBarrier() {
`,
    to: `const NOT_AT_ONCE = -2;
/** Whether OnlyRun does the same as _runWithRetry */
function runsInOneGo(task, retryPolicy) {
	const { proc } = task;
	return task.whole === true && task.timeout === void 0 && (task.retry_policy ?? retryPolicy) === void 0 && proc.restNow !== void 0 && proc.takesWhole() && proc.first.startWhole !== void 0;
}
/** The run of the only task of a step. It takes the place of what _startOnlyTask makes when the task starts others */
var OnlyRun = class {
	executingTasksMap;
	barrier;
	retryPolicy;
	loop;
	task;
	signal;
	configurable;
	own;
	node;
	value;
	wake;
	settle;
	constructor(runner, task, signal, retryPolicy) {
		this.barrier = this;
		this.retryPolicy = retryPolicy;
		this.loop = runner.loop;
		this.task = task;
		this.signal = signal;
		this.configurable = { [CONFIG_KEY_CALL]: call.bind(this, runner, task) };
		const own = patchConfigurable(task.config, this.configurable);
		own.signal = signal;
		if (own.executionInfo != null) own.executionInfo = {
			...own.executionInfo,
			nodeFirstAttemptTime: Date.now()
		};
		own.runId = void 0;
		own.tags = [...own.tags];
		own.metadata = { ...own.metadata };
		this.own = own;
		signal[ALONE] = true;
	}
	/** What the node returns, or that it started another task before that */
	start() {
		const node = this.task.proc.first.startWhole(this.task.input, this.own);
		this.node = node instanceof Promise ? node : Promise.resolve(node);
		return new Promise((resolve, reject) => {
			this.wake = resolve;
			this.node.then(resolve, reject);
		});
	}
	next() {
		this.signal[ALONE] = false;
		this.wake(PROMISE_ADDED_SYMBOL);
	}
	async scheduleTask(task, writeIdx, call) {
		this.signal[ALONE] = false;
		if (this.executingTasksMap === void 0) this.executingTasksMap = /* @__PURE__ */ new Map([[this.task.id, new Promise((resolve) => {
			this.settle = resolve;
		})]]);
		return this.loop.acceptPush(task, writeIdx, call);
	}
	/** Hands the rest to _runWithRetry */
	goOn(left, failed, error) {
		const { task, signal, own } = this;
		const { proc } = task;
		const executionInfo = own.executionInfo;
		const complete = () => {
			const made = patchConfigurable(task.config, this.configurable);
			made.signal = signal;
			made.executionInfo = executionInfo;
			return made;
		};
		const run = () => {
			if (failed) return Promise.reject(error);
			return proc.restWhole(left > 0 ? Promise.resolve(this.value) : proc.first.endWhole(this.node, task.input, own), Math.max(left, 0), signal, task.config, complete);
		};
		const settled = _runWithRetry(task, this.retryPolicy, this.configurable, signal, {
			own,
			complete,
			run
		}).catch((error) => ({
			task,
			error,
			signalAborted: signal.aborted
		}));
		if (this.settle !== void 0) this.settle(settled);
		else this.executingTasksMap = /* @__PURE__ */ new Map([[task.id, settled]]);
	}
	waited() {
		return new Promise((resolve) => {
			this.wake = resolve;
			this.executingTasksMap.get(this.task.id).then(resolve);
		});
	}
};
function createPromiseBarrier() {
`,
  },
  {
    // Goes on with a run that has begun, see OnlyRun
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `async function _runWithRetry(pregelTask, retryPolicy, configurable, signal) {
`,
    to: `async function _runWithRetry(pregelTask, retryPolicy, configurable, signal, begun) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `	if (configurable) {
		config = patchConfigurable(config, configurable);
`,
    to: `	if (begun !== void 0) {
		config = begun.own;
		complete = begun.complete;
	} else if (configurable) {
		config = patchConfigurable(config, configurable);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `	const firstAttemptTime = Date.now();
	if (config.executionInfo != null) config`,
    to: `	const firstAttemptTime = Date.now();
	if (begun === void 0 && config.executionInfo != null) config`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `		if (signal?.aborted) break;
		pregelTask.writes.splice(0, pregelTask.writes.length);
`,
    to: `		if (begun === void 0) {
			if (signal?.aborted) break;
			pregelTask.writes.splice(0, pregelTask.writes.length);
		}
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/retry.js",
    from: `			if (pregelTask.timeout !== void 0) result`,
    to: `			if (begun !== void 0) result = await begun.run();
			else if (pregelTask.timeout !== void 0) result`,
  },
  {
    // The part of invokeWhole after the first step, at once as far as it can: the number of the step to go on with, or -1
    file: "@langchain/core/dist/runnables/base.js",
    from: `	async invokeWhole(input, own, shared, complete) {
		const signal = own.signal;
		let value = await raceWithSignal(this.first.runWhole(input, own), signal);
		let config;
		for (let i = 0; i <= this.middle.length; i += 1) {
`,
    to: `	invokeWhole(input, own, shared, complete) {
		return this.restWhole(this.first.runWhole(input, own), 0, own.signal, shared, complete);
	}
	restNow(value, shared, signal) {
		if (signal[ALONE] !== true || Runnable.isRunnable(value)) return 0;
		this.first.keepWhole(value);
		const count = this.middle.length;
		for (let i = 0; i <= count; i += 1) {
			const step = i === count ? this.last : this.middle[i];
			if (step.runNow === void 0 || !step.runNow(value, shared)) return i;
			if (signal[ALONE] !== true) return i + 1;
		}
		return -1;
	}
	/** The part of invokeWhole from a step on */
	async restWhole(first, from, signal, shared, complete) {
		let value = await raceWithSignal(first, signal);
		let config;
		for (let i = from; i <= this.middle.length; i += 1) {
`,
  },
  {
    // The parts of runWhole, for a caller that waits for the node itself
    file: "langchain/dist/agents/RunnableCallable.js",
    from: `	/** As invoke, with complete settings made for this call, when nothing listens */
	async runWhole(input, config) {
		const returnValue = await AsyncLocalStorageProviderSingleton.runWhole(config, () => this.func(input, config));
`,
    to: `	startWhole(input, config) {
		return AsyncLocalStorageProviderSingleton.runWhole(config, () => this.func(input, config));
	}
	keepWhole(returnValue) {
		this.#state = returnValue;
	}
	/** As invoke, with complete settings made for this call, when nothing listens */
	async runWhole(input, config) {
		return this.endWhole(this.startWhole(input, config), input, config);
	}
	async endWhole(started, input, config) {
		const returnValue = await started;
`,
  },
  {
    // A new run without the hidden step that only hands the input to the first nodes: its writes are made before anything else happens. Whatever is not plain starts in the old way
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	tickNow(params) {
`,
    to: `	/** Does the first step (the input) and the hidden one after it at once. False, with nothing done, when they have to be steps */
	_startNow({ inputKeys, writesNow }) {
		const { config, channels, nodes, input } = this;
		const { configurable } = config;
		if (writesNow !== true || this.waits || this.manager !== void 0 || this.status !== "pending" || this.step !== -1 || this.isNested || this.addressed || this.toInterrupt.length > 0 || this.store || this.checkpointer || this.cache || this.hasDeltaChannels || this._deltaWritesVersioned || this._exitDeltaWrites !== void 0 || this.checkpointPendingWrites.length > 0 || this.durability === "sync" || this.stream.lastValues === void 0 || this.stream.modes.has("tasks") || this.stream.modes.has("debug") || this.stream.modes.has("checkpoints")) return false;
		if (input === INPUT_RESUMING || input === void 0 || input === null || isCommand(input) || Array.isArray(inputKeys) || this.triggerToNodes == null || this.control != null && this.control.drainRequested) return false;
		if (configurable !== void 0 && configurable !== null && (CONFIG_KEY_SCRATCHPAD in configurable || CONFIG_KEY_RESUMING in configurable || configurable["__pregel_checkpointer"] || configurable[CONFIG_KEY_ABORT_SIGNALS] !== void 0) || config.signal !== void 0 || this.isResuming) return false;
		const names = this.triggerToNodes[inputKeys];
		const proc = names?.length === 1 ? nodes[names[0]] : void 0;
		const channel = channels[inputKeys];
		if (proc === void 0 || channel === void 0 || channel.lc_graph_name !== "EphemeralValue" || channel.isAvailable() || channels["__pregel_tasks"]?.isAvailable()) return false;
		const steps = stepsWithoutVersions(channels, nodes, this.interruptBefore, this.interruptAfter);
		if (steps === void 0) return false;
		const inputWrites = [[inputKeys, input]];
		ensureMessageIds(channels, inputWrites, this.inputRunId);
		channel.update([inputWrites[0][1]]);
		const writes = writesOfInput(proc, channels, nodes);
		channel.update([]);
		if (writes === void 0) return false;
		this.skipDoneTasks = true;
		this._resumeLoadedWrites = [];
		this._reappliedTaskIds = /* @__PURE__ */ new Set();
		this._deltaChannelsForcedSnapshot = /* @__PURE__ */ new Set();
		this.input = INPUT_DONE;
		this.step = 0;
		this.plainSteps = steps;
		this.config = patchConfigurable(config, {
			[CONFIG_KEY_REPLAY_STATE]: void 0,
			[CONFIG_KEY_ABORT_SIGNALS]: {
				externalAbortSignal: void 0,
				timeoutAbortSignal: void 0,
				composedAbortSignal: new AbortController().signal
			}
		});
		ensureMessageIds(channels, writes);
		this.updatedChannels = _applyWritesWithoutVersions(channels, [{
			writes,
			triggers: [inputKeys]
		}], steps);
		const valuesOutput = outputValues(this.outputKeys, writes, channels);
		this._putCheckpoint({ source: "loop" });
		this._emitValuesWithCheckpointMeta(valuesOutput);
		return true;
	}
	tickNow(params) {
		if (this.input !== INPUT_DONE && this._startNow(params)) return this._nextNow(params, true, []);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		this._emitValuesWithCheckpointMeta(valuesOutput);
		if (!plain && shouldInterrupt(`,
    to: `		this._emitValuesWithCheckpointMeta(valuesOutput);
		return this._nextNow(params, plain, finished);
	}
	/** The second half of tickNow: the tasks of the next step */
	_nextNow(params, plain, finished) {
		if (!plain && shouldInterrupt(`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `import { CONFIG_KEY_CHECKPOINT_ID,`,
    to: `import { CONFIG_KEY_ABORT_SIGNALS, CONFIG_KEY_CHECKPOINT_ID,`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `import { _applyWrites, _applyWritesWithoutVersions, `,
    to: `import { _applyWrites, _applyWritesWithoutVersions, writesOfInput, `,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `export { _applyWrites, _applyWritesWithoutVersions, `,
    to: `/** What a hidden node that only writes makes of the input in its channel, or nothing when it has to run as a task */
function writesOfInput(proc, channels, processes) {
	const input = _procInput(proc, channels, true);
	const writes = input === void 0 ? void 0 : writesOf(proc, input, processes);
	return writes === void 0 || writes.length === 0 ? void 0 : writes;
}
export { _applyWrites, _applyWritesWithoutVersions, writesOfInput, `,
  },
  {
    // The only task of a plain step hands its writes straight to the channels, and the next task is the one its route chose: nothing is kept as pending, sorted by channel or searched
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	tickNow(params) {
`,
    to: `	/** What putWrites does for the only task of a plain step, except for keeping the writes: _takeOver uses them next */
	handOver(task) {
		ensureMessageIds(this.channels, task.writes);
		if (this.stream.modes.has("updates")) this._outputWrites(task.id, task.writes);
		this.handed = task;
	}
	/** The next step after a task that was handed over */
	_takeOver(params, task) {
		const { channels, nodes } = this;
		const { writes } = task;
		let updated;
		try {
			updated = _applyOnlyWrites(channels, writes, this.plainSteps);
			if (updated === void 0) this.updatedChannels = _applyWritesWithoutVersions(channels, [task], this.plainSteps);
		} catch (error) {
			this._writtenTaskIds.add(task.id);
			for (const [chan, value] of writes) this.checkpointPendingWrites.push([task.id, chan, value]);
			throw error;
		}
		const valuesOutput = outputValues(this.outputKeys, writes, channels);
		this.checkpointPendingWrites = [];
		this._putCheckpoint({ source: "loop" });
		this._emitValuesWithCheckpointMeta(valuesOutput);
		if (updated === void 0) return this._nextNow(params, true, []);
		const path = nextPath(channels, updated, this.triggerToNodes);
		if (path === void 0) {
			this.updatedChannels = new Set(updated);
			return this._nextNow(params, true, []);
		}
		if (this.step > this.stop) {
			this.status = "out_of_steps";
			return false;
		}
		const next = path === null ? void 0 : _prepareSingleTask(path, this.checkpoint, this.checkpointPendingWrites, nodes, channels, this.config, true, {
			step: this.step,
			checkpointer: this.checkpointer,
			manager: this.manager,
			store: this.store,
			stream: this.stream,
			randomTaskIds: true,
			withoutVersions: true,
			pendingWritesIndex: NO_PENDING_WRITES
		}, path[0] === "__pregel_pull" && params.writesNow === true && this.manager === void 0);
		this.lone = next;
		if (next === void 0) {
			this.tasks = {};
			this.status = "done";
			return false;
		}
		this.tasks = { [next.id]: next };
		if (this.control != null && this.control.drainRequested) {
			this.status = "draining";
			return false;
		}
		return true;
	}
	tickNow(params) {
		if (this.handed !== void 0) {
			const task = this.handed;
			this.handed = void 0;
			if (this.status === "pending") return this._takeOver(params, task);
		}
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `	plainSteps;
`,
    to: `	plainSteps;
	/** The only task of the step, when there is just one */
	lone;
	/** The task whose writes the next step takes over */
	handed;
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		if (!plain) this._outputCachedWrites(taskList);
		return true;
`,
    to: `		if (!plain) this._outputCachedWrites(taskList);
		this.lone = taskList.length === 1 ? taskList[0] : void 0;
		return true;
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `		if (this.input !== INPUT_DONE && this.input !== INPUT_RESUMING) await this._first(inputKeys);
`,
    to: `		this.lone = void 0;
		if (this.input !== INPUT_DONE && this.input !== INPUT_RESUMING) await this._first(inputKeys);
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/loop.js",
    from: `import { _applyWrites, _applyWritesWithoutVersions, writesOfInput, `,
    to: `import { NO_PENDING_WRITES, _applyOnlyWrites, nextPath, _applyWrites, _applyWritesWithoutVersions, writesOfInput, `,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/algo.js",
    from: `export { _applyWrites, _applyWritesWithoutVersions, writesOfInput, `,
    to: `/** _applyWritesWithoutVersions for one task that writes to each channel once: the names of the channels with a new value. Nothing, before any change, when it is not that simple */
function _applyOnlyWrites(channels, writes, steps) {
	if (steps.others.length > 0) return;
	const names = [];
	const values = [];
	for (const [chan, value] of writes) {
		if (IGNORE.has(chan) || !(chan in channels)) continue;
		if (names.includes(chan)) return;
		names.push(chan);
		values.push(value);
	}
	const updated = [];
	const open = [];
	for (let i = 0; i < names.length; i += 1) {
		const chan = names[i];
		const channel = channels[chan];
		if (updateChannel(channel, chan, [values[i]]) && channel.isAvailable()) updated.push(chan);
		if (steps.cleared.has(chan)) open.push(chan);
	}
	for (const chan of steps.open) if (!updated.includes(chan)) channels[chan].update([]);
	steps.open = open;
	return updated;
}
/** The path of the next task: null when there is none, nothing when there are several */
function nextPath(channels, updated, triggerToNodes) {
	let path = null;
	const tasks = channels[TASKS];
	if (tasks?.isAvailable()) {
		const { length } = tasks.get();
		if (length > 1) return;
		if (length === 1) path = [PUSH, 0];
	}
	for (const chan of updated) {
		const names = triggerToNodes[chan];
		if (names == null || names.length === 0) continue;
		if (path !== null || names.length > 1) return;
		path = [PULL, names[0]];
	}
	return path;
}
export { NO_PENDING_WRITES, _applyOnlyWrites, nextPath, _applyWrites, _applyWritesWithoutVersions, writesOfInput, `,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `	async tick(options = {}) {
		const { timeout, retryPolicy, onStepWrite, maxConcurrency } = options;
`,
    to: `	tick(options = {}) {
		const run = this._onlyRun(options);
		return run === void 0 ? this._tick(options) : this._tickOnly(options, run);
	}
	/** The run of the only task of a plain step, or nothing when the step is not that simple */
	_onlyRun({ timeout, retryPolicy, onStepWrite, maxConcurrency, signal }) {
		const { loop } = this;
		const { lone: task } = loop;
		if (task === void 0 || !loop.plainSteps || loop.isNested || task.writes.length > 0 || timeout || signal !== void 0 || onStepWrite !== void 0 || maxConcurrency !== void 0 && !(maxConcurrency > 0)) return;
		const previous = loop.config.configurable?.[CONFIG_KEY_ABORT_SIGNALS];
		if (previous === void 0 || previous.externalAbortSignal !== void 0 || previous.timeoutAbortSignal !== void 0 || !runsInOneGo(task, retryPolicy)) return;
		const controller = new AbortController();
		const { signals } = this._initializeAbortSignals({ exceptionSignal: controller.signal });
		const run = new OnlyRun(this, task, signals.composedAbortSignal, retryPolicy);
		run.controller = controller;
		run.signals = signals;
		return run;
	}
	async _tickOnly(options, run) {
		const { task } = run;
		let left = 0;
		let failed = false;
		let error;
		try {
			const value = await run.start();
			run.isAdded = value === PROMISE_ADDED_SYMBOL;
			if (!run.isAdded) {
				run.value = value;
				left = NOT_AT_ONCE;
				left = task.proc.restNow(value, task.config, run.signal);
			}
		} catch (e) {
			failed = left === NOT_AT_ONCE;
			error = e;
			run.node ??= Promise.reject(e);
		}
		if (left === -1 && !failed) {
			if (this.nodeFinished && (task.config?.tags == null || !task.config.tags.includes("langsmith:hidden"))) this.nodeFinished(String(task.name));
			if (task.writes.length === 0) task.writes.push([NO_WRITES, null]);
			this.loop.handOver(task);
			return;
		}
		run.goOn(left, failed, error);
		await this._tick(options, run);
	}
	async _tick(options, begun) {
		const { timeout, retryPolicy, onStepWrite, maxConcurrency } = options;
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `		const exceptionSignalController = new AbortController();
		const exceptionSignal = exceptionSignalController.signal;
		const stepTimeoutSignal = timeout ? AbortSignal.timeout(timeout) : void 0;
		const allTasks = Object.values(this.loop.tasks);
		const pendingTasks = allTasks.filter((t) => t.writes.length === 0);
		const { signals, disposeCombinedSignal } = this._initializeAbortSignals({
`,
    to: `		const exceptionSignalController = begun === void 0 ? new AbortController() : begun.controller;
		const exceptionSignal = exceptionSignalController.signal;
		const stepTimeoutSignal = timeout ? AbortSignal.timeout(timeout) : void 0;
		const allTasks = begun === void 0 ? Object.values(this.loop.tasks) : [begun.task];
		const pendingTasks = begun === void 0 ? allTasks.filter((t) => t.writes.length === 0) : allTasks;
		const { signals, disposeCombinedSignal } = begun !== void 0 ? begun : this._initializeAbortSignals({
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `			if (runsInOneGo(task, retryPolicy)) {
`,
    to: `			if (begun !== void 0) {
				started = begun;
				settled = begun.isAdded ? PROMISE_ADDED_SYMBOL : await begun.waited();
			} else if (runsInOneGo(task, retryPolicy)) {
`,
  },
  {
    // Used by the change above
    file: "@langchain/langgraph/dist/pregel/runner.js",
    from: `	wake;
	settle;
`,
    to: `	wake;
	settle;
	controller;
	signals;
	isAdded = false;
	disposeCombinedSignal;
`,
  },
];

// The constructor of RunTree defined each of its 31 fields as undefined with a descriptor; to assign undefined makes the same object
const fields = {
  file: "langsmith/lib/run_trees.mjs",
  start: "export class RunTree {\n    constructor(originalConfig) {\n",
  end: "        // If you pass in a run tree directly, return a shallow clone\n",
  count: 31,
};

for (const { file, from, to } of patches) {
  const full = path.join(process.argv[2], file);
  const parts = fs.readFileSync(full, "utf8").split(from);
  if (parts.length !== 2) throw new Error(`${file}: the part to patch is there ${parts.length - 1} times, not once`);
  fs.writeFileSync(full, parts.join(to));
}
{
  const full = path.join(process.argv[2], fields.file);
  const text = fs.readFileSync(full, "utf8");
  const start = text.indexOf(fields.start);
  const end = text.indexOf(fields.end, start);
  let count = 0;
  const made = text.slice(start, end).replace(
    /Object\.defineProperty\(this, "(\w+)", \{\s+enumerable: true,\s+configurable: true,\s+writable: true,\s+value: void 0\s+\}\);/g,
    (_, name) => { count++; return `this.${name} = void 0;`; });
  if (start < 0 || end < 0 || count !== fields.count || made.includes("defineProperty")) throw new Error(`${fields.file}: ${count} fields found, not ${fields.count}`);
  fs.writeFileSync(full, text.slice(0, start) + made + text.slice(end));
}
console.log(`[patch] ${patches.length + 1} changes`);
