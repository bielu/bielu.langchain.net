// ReadableStream for the compiled SDK: the default streams of the standard (https://streams.spec.whatwg.org/), with the steps of
// its algorithms in the same order, so that promises settle in the ticks they do in Node. It replaces the polyfill's, whose many
// small functions and checks cost about a tenth of an agent's answer compiled. Byte streams are the polyfill's; pipeTo, pipeThrough
// and tee use only the public reader and writer, so the polyfill's TransformStream and WritableStream work with it.
import { ReadableStream as PolyfillReadableStream } from "web-streams-polyfill";

const noop = () => {};
const resolved = value => Promise.resolve(value);

// "A promise resolved with" the result, as the polyfill and Node make it: a new promise, so that one a source returns is followed
// in the ticks the standard has
const resolvedWith = value => new Promise(resolve => resolve(value));

function call(fn, self, args) {
  try { return fn === undefined ? resolved(undefined) : resolvedWith(fn.apply(self, args)); }
  catch (e) { return Promise.reject(e); }
}

function released() { return new TypeError("Reader was released and can no longer be used to monitor the stream's closedness"); }

export class ReadableStreamDefaultController {
  constructor() { throw new TypeError("Illegal constructor"); }

  get desiredSize() {
    const s = this._stream._state;
    return s === "errored" ? null : s === "closed" ? 0 : this._highWaterMark - this._queueSize;
  }

  close() {
    if (!canCloseOrEnqueue(this)) throw new TypeError("The stream is not in a state that permits close");
    this._closeRequested = true;
    if (this._queue.length === 0) { clearAlgorithms(this); streamClose(this._stream); }
  }

  enqueue(chunk) {
    if (!canCloseOrEnqueue(this)) throw new TypeError("The stream is not in a state that permits enqueue");
    const stream = this._stream;
    const reader = stream._reader;
    if (reader !== undefined && reader._requests.length > 0) {
      reader._requests.shift()._chunk(chunk);
    } else {
      let size = 1;
      if (this._size !== undefined) {
        try { size = this._size(chunk); } catch (e) { controllerError(this, e); throw e; }
        if (typeof size !== "number" || !(size >= 0) || size === Infinity) {
          const e = new RangeError("Size must be a finite, non-NaN, non-negative number.");
          controllerError(this, e);
          throw e;
        }
      }
      this._queue.push(chunk, size);
      this._queueSize += size;
    }
    callPullIfNeeded(this);
  }

  error(e) { controllerError(this, e); }
}

function canCloseOrEnqueue(c) { return !c._closeRequested && c._stream._state === "readable"; }

function clearAlgorithms(c) { c._pull = undefined; c._cancel = undefined; c._size = undefined; }

function controllerError(c, e) {
  const stream = c._stream;
  if (stream._state !== "readable") return;
  c._queue = []; c._queueSize = 0;
  clearAlgorithms(c);
  streamError(stream, e);
}

function shouldCallPull(c) {
  if (!canCloseOrEnqueue(c) || !c._started) return false;
  const reader = c._stream._reader;
  if (reader !== undefined && reader._requests.length > 0) return true;
  return c._highWaterMark - c._queueSize > 0;
}

function callPullIfNeeded(c) {
  if (!shouldCallPull(c)) return;
  if (c._pulling) { c._pullAgain = true; return; }
  c._pulling = true;
  call(c._pull, c._source, [c]).then(() => {
    c._pulling = false;
    if (c._pullAgain) { c._pullAgain = false; callPullIfNeeded(c); }
  }, e => controllerError(c, e));
}

function streamClose(stream) {
  stream._state = "closed";
  const reader = stream._reader;
  if (reader === undefined) return;
  settleClosed(reader, "resolved");
  const requests = reader._requests;
  if (requests.length > 0) { reader._requests = []; for (const r of requests) r._close(); }
}

function streamError(stream, e) {
  stream._state = "errored";
  stream._storedError = e;
  const reader = stream._reader;
  if (reader === undefined) return;
  settleClosed(reader, "rejected", e);
  const requests = reader._requests;
  if (requests.length > 0) { reader._requests = []; for (const r of requests) r._error(e); }
}

function streamCancel(stream, reason) {
  stream._disturbed = true;
  if (stream._state === "closed") return resolved(undefined);
  if (stream._state === "errored") return Promise.reject(stream._storedError);
  streamClose(stream);
  const c = stream._controller;
  c._queue = []; c._queueSize = 0;
  const result = call(c._cancel, c._source, [reason]);
  clearAlgorithms(c);
  return result.then(noop);
}

// The closed promise of a reader is made when somebody asks for it: until then only its state is kept, and a reader whose lock is
// released makes no TypeError for a promise that nobody can see
function settleClosed(reader, state, value) {
  const p = reader._closedPromise;
  if (p === undefined) { reader._closedState = state; reader._closedValue = value; return; }
  if (reader._closedState !== "pending") {
    // released before: the promise is replaced by a rejected one, as ReadableStreamReaderGenericRelease does
    reader._closedPromise = undefined; reader._closedState = state; reader._closedValue = value;
    return;
  }
  reader._closedState = state; reader._closedValue = value;
  if (state === "resolved") reader._closedResolve(undefined); else reader._closedReject(value);
}

class ReadRequest {
  constructor(resolve, reject) { this._resolve = resolve; this._reject = reject; }
  _chunk(chunk) { this._resolve({ done: false, value: chunk }); }
  _close() { this._resolve({ done: true, value: undefined }); }
  _error(e) { this._reject(e); }
}

// ReadableStreamDefaultReaderRead with a read request: chunk steps run at once for a chunk in the queue
function readInto(reader, request) {
  const stream = reader._stream;
  stream._disturbed = true;
  if (stream._state === "closed") { request._close(); return; }
  if (stream._state === "errored") { request._error(stream._storedError); return; }
  const c = stream._controller;
  if (c._queue.length > 0) {
    const chunk = c._queue.shift();
    c._queueSize -= c._queue.shift();
    if (c._queueSize < 0) c._queueSize = 0;
    if (c._closeRequested && c._queue.length === 0) { clearAlgorithms(c); streamClose(stream); }
    else callPullIfNeeded(c);
    request._chunk(chunk);
    return;
  }
  reader._requests.push(request);
  callPullIfNeeded(c);
}

export class ReadableStreamDefaultReader {
  constructor(stream) {
    if (!Function.prototype[Symbol.hasInstance].call(ReadableStream, stream)) throw new TypeError("ReadableStreamDefaultReader constructor can only accept readable streams");
    if (stream._reader !== undefined) throw new TypeError("This stream has already been locked for exclusive reading by another reader");
    this._stream = stream;
    this._requests = [];
    stream._reader = this;
    this._closedPromise = undefined;
    this._closedState = stream._state === "readable" ? "pending" : stream._state === "closed" ? "resolved" : "rejected";
    this._closedValue = stream._storedError;
  }

  get closed() {
    let p = this._closedPromise;
    if (p !== undefined) return p;
    const state = this._closedState;
    if (state === "pending") {
      p = new Promise((resolve, reject) => { this._closedResolve = resolve; this._closedReject = reject; });
    } else if (state === "resolved") {
      p = resolved(undefined);
    } else {
      p = Promise.reject(state === "released" ? released() : this._closedValue);
    }
    p.catch(noop);
    return this._closedPromise = p;
  }

  read() {
    const stream = this._stream;
    if (stream === undefined) return Promise.reject(new TypeError("Cannot read from a stream using a released reader"));
    stream._disturbed = true;
    if (stream._state === "closed") return resolved({ done: true, value: undefined });
    if (stream._state === "errored") return Promise.reject(stream._storedError);
    const c = stream._controller;
    if (c._queue.length > 0) {
      const chunk = c._queue.shift();
      c._queueSize -= c._queue.shift();
      if (c._queueSize < 0) c._queueSize = 0;
      if (c._closeRequested && c._queue.length === 0) { clearAlgorithms(c); streamClose(stream); }
      else callPullIfNeeded(c);
      return resolved({ done: false, value: chunk });
    }
    return new Promise((resolve, reject) => {
      this._requests.push(new ReadRequest(resolve, reject));
      callPullIfNeeded(c);
    });
  }

  releaseLock() {
    const stream = this._stream;
    if (stream === undefined) return;
    // ReadableStreamReaderGenericRelease: a pending closed promise is rejected, a settled one replaced by a rejected one
    if (this._closedPromise !== undefined && this._closedState === "pending") {
      this._closedState = "released";
      this._closedReject(released());
    } else {
      this._closedPromise = undefined;
      this._closedState = "released";
    }
    stream._reader = undefined;
    this._stream = undefined;
    const requests = this._requests;
    if (requests.length > 0) {
      this._requests = [];
      const e = new TypeError("Reader was released");
      for (const r of requests) r._error(e);
    }
  }

  cancel(reason) {
    const stream = this._stream;
    if (stream === undefined) return Promise.reject(new TypeError("Cannot cancel a stream using a released reader"));
    return streamCancel(stream, reason);
  }
}

const AsyncIteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}).prototype);

class ReadableStreamAsyncIterator {
  constructor(reader, preventCancel) { this._reader = reader; this._preventCancel = preventCancel; this._ongoing = undefined; this._finished = false; }

  next() {
    const step = () => {
      if (this._finished) return resolved({ value: undefined, done: true });
      const reader = this._reader;
      return reader.read().then(result => {
        this._ongoing = undefined;
        if (result.done) { this._finished = true; reader.releaseLock(); return { value: undefined, done: true }; }
        return { value: result.value, done: false };
      }, e => { this._ongoing = undefined; this._finished = true; reader.releaseLock(); throw e; });
    };
    this._ongoing = this._ongoing ? this._ongoing.then(step, step) : step();
    return this._ongoing;
  }

  return(value) {
    const step = () => {
      if (this._finished) return resolved({ value, done: true });
      this._finished = true;
      const reader = this._reader;
      if (!this._preventCancel) {
        const result = reader.cancel(value);
        reader.releaseLock();
        return result.then(() => ({ value, done: true }));
      }
      reader.releaseLock();
      return resolved({ value, done: true });
    };
    return this._ongoing ? this._ongoing.then(step, step) : step();
  }
}
Object.setPrototypeOf(ReadableStreamAsyncIterator.prototype, AsyncIteratorPrototype);

export class ReadableStream {
  constructor(underlyingSource = undefined, strategy = {}) {
    if (underlyingSource === null) throw new TypeError("The underlying source cannot be null");
    const source = underlyingSource ?? {};
    if (source.type !== undefined) {
      if (String(source.type) === "bytes") return new PolyfillReadableStream(underlyingSource, strategy);
      throw new TypeError(`${source.type} is not a valid enumeration value for ReadableStreamType`);
    }
    const size = strategy?.size;
    if (size !== undefined && typeof size !== "function") throw new TypeError("size must be a function");
    const highWaterMark = strategy?.highWaterMark === undefined ? 1 : Number(strategy.highWaterMark);
    if (Number.isNaN(highWaterMark) || highWaterMark < 0) throw new RangeError("Invalid highWaterMark");
    const start = source.start, pull = source.pull, cancel = source.cancel;
    if (start !== undefined && typeof start !== "function") throw new TypeError("start must be a function");
    if (pull !== undefined && typeof pull !== "function") throw new TypeError("pull must be a function");
    if (cancel !== undefined && typeof cancel !== "function") throw new TypeError("cancel must be a function");

    this._state = "readable";
    this._reader = undefined;
    this._storedError = undefined;
    this._disturbed = false;
    const c = Object.create(ReadableStreamDefaultController.prototype);
    c._stream = this;
    c._source = source;
    c._queue = [];
    c._queueSize = 0;
    c._started = false;
    c._closeRequested = false;
    c._pullAgain = false;
    c._pulling = false;
    c._size = size;
    c._highWaterMark = highWaterMark;
    c._pull = pull;
    c._cancel = cancel;
    this._controller = c;
    const startResult = start === undefined ? undefined : start.call(source, c);
    resolvedWith(startResult).then(() => { c._started = true; callPullIfNeeded(c); }, e => controllerError(c, e));
  }

  static [Symbol.hasInstance](value) {
    if (Function.prototype[Symbol.hasInstance].call(this, value)) return true;
    return this === ReadableStream && value instanceof PolyfillReadableStream;
  }

  get locked() { return this._reader !== undefined; }

  cancel(reason = undefined) {
    if (this._reader !== undefined) return Promise.reject(new TypeError("Cannot cancel a stream that already has a reader"));
    return streamCancel(this, reason);
  }

  getReader(options = undefined) {
    const mode = options?.mode;
    if (mode !== undefined) {
      if (String(mode) === "byob") throw new TypeError("Cannot use a BYOB reader with a non-byte stream");
      throw new TypeError(`${mode} is not a valid enumeration value for ReadableStreamReaderMode`);
    }
    return new ReadableStreamDefaultReader(this);
  }

  pipeThrough(transform, options = {}) {
    const { writable, readable } = transform ?? {};
    if (writable === undefined || readable === undefined) throw new TypeError("transform must have a writable and a readable");
    if (this.locked) throw new TypeError("ReadableStream.prototype.pipeThrough cannot be used on a locked ReadableStream");
    if (writable.locked) throw new TypeError("ReadableStream.prototype.pipeThrough cannot be used on a locked WritableStream");
    this.pipeTo(writable, options).catch(noop);
    return readable;
  }

  pipeTo(destination, options = {}) {
    if (this.locked) return Promise.reject(new TypeError("ReadableStream.prototype.pipeTo cannot be used on a locked ReadableStream"));
    if (destination === undefined || typeof destination.getWriter !== "function") return Promise.reject(new TypeError("pipeTo needs a WritableStream"));
    if (destination.locked) return Promise.reject(new TypeError("ReadableStream.prototype.pipeTo cannot be used on a locked WritableStream"));
    return pipe(this, destination, !!options?.preventClose, !!options?.preventAbort, !!options?.preventCancel, options?.signal);
  }

  tee() { return tee(this); }

  values(options = undefined) {
    return new ReadableStreamAsyncIterator(this.getReader(), !!options?.preventCancel);
  }

  [Symbol.asyncIterator](options = undefined) { return this.values(options); }

  static from(asyncIterable) {
    if (asyncIterable instanceof ReadableStream) return asyncIterable;
    const method = asyncIterable?.[Symbol.asyncIterator] ?? asyncIterable?.[Symbol.iterator];
    if (typeof method !== "function") throw new TypeError("ReadableStream.from needs an iterable");
    const iterator = method.call(asyncIterable);
    const sync = asyncIterable[Symbol.asyncIterator] === undefined;
    return new ReadableStream({
      pull(controller) {
        return resolved(iterator.next()).then(result => {
          if (result === null || typeof result !== "object") throw new TypeError("The promise returned by the iterator.next() method must fulfill with an object");
          if (result.done) controller.close();
          else return sync ? resolved(result.value).then(v => controller.enqueue(v)) : controller.enqueue(result.value);
        });
      },
      cancel(reason) {
        const ret = iterator.return;
        if (ret === undefined) return undefined;
        return resolved(ret.call(iterator, reason)).then(result => {
          if (result === null || typeof result !== "object") throw new TypeError("The promise returned by the iterator.return() method must fulfill with an object");
        });
      },
    }, { highWaterMark: 0 });
  }
}
Object.defineProperty(ReadableStream.prototype, Symbol.toStringTag, { value: "ReadableStream", configurable: true });

// ReadableStreamPipeTo with a reader of ours and a writer of the destination. A chunk is given to the writer in the read
// request's chunk steps, as the standard does, so that a shutdown has only the writes to wait for.
function pipe(source, destination, preventClose, preventAbort, preventCancel, signal) {
  const reader = source.getReader();
  const writer = destination.getWriter();
  source._disturbed = true;
  let shuttingDown = false;
  let currentWrite = resolved(undefined);
  return new Promise((resolve, reject) => {
    let abort;
    const finalize = (isError, error) => {
      writer.releaseLock();
      reader.releaseLock();
      if (signal !== undefined) signal.removeEventListener("abort", abort);
      if (isError) reject(error); else resolve(undefined);
    };
    const waitForWrites = () => { const old = currentWrite; return old.then(() => (old !== currentWrite ? waitForWrites() : undefined), () => (old !== currentWrite ? waitForWrites() : undefined)); };
    const shutdown = (action, isError, error) => {
      if (shuttingDown) return;
      shuttingDown = true;
      waitForWrites().then(() => {
        if (action === undefined) { finalize(isError, error); return; }
        let p;
        try { p = action(); } catch (e) { p = Promise.reject(e); }
        p.then(() => finalize(isError, error), e => finalize(true, e));
      });
    };
    const abortDestination = error => (writer.desiredSize !== null ? writer.abort(error) : resolved(undefined));
    const cancelSource = error => (source._state === "readable" ? reader.cancel(error) : resolved(undefined));
    if (signal !== undefined) {
      abort = () => {
        const error = signal.reason;
        const actions = [];
        if (!preventAbort) actions.push(() => abortDestination(error));
        if (!preventCancel) actions.push(() => cancelSource(error));
        shutdown(() => Promise.all(actions.map(a => a())), true, error);
      };
      if (signal.aborted) { abort(); return; }
      signal.addEventListener("abort", abort);
    }
    reader.closed.then(() => {
      if (!preventClose) shutdown(() => writer.close(), false);
      else shutdown(undefined, false);
    }, e => {
      if (!preventAbort) shutdown(() => writer.abort(e), true, e);
      else shutdown(undefined, true, e);
    });
    writer.closed.then(() => {
      const e = new TypeError("the destination writable stream closed before all data could be piped to it");
      if (!preventCancel) shutdown(() => cancelSource(e), true, e); else shutdown(undefined, true, e);
    }, e => {
      if (!preventCancel) shutdown(() => cancelSource(e), true, e); else shutdown(undefined, true, e);
    });
    const request = {
      _chunk(chunk) {
        currentWrite = writer.write(chunk);
        currentWrite.catch(noop);
        step();
      },
      _close: noop,
      _error: noop,
    };
    const step = () => {
      if (shuttingDown) return;
      writer.ready.then(() => { if (!shuttingDown) readInto(reader, request); }, noop);
    };
    step();
  });
}

// ReadableStreamDefaultTee
function tee(stream) {
  const reader = stream.getReader();
  let reading = false, readAgain = false, canceled1 = false, canceled2 = false, reason1, reason2;
  let branch1, branch2, resolveCancel;
  const cancelPromise = new Promise(r => { resolveCancel = r; });
  const pull = () => {
    if (reading) { readAgain = true; return resolved(undefined); }
    reading = true;
    reader.read().then(({ value, done }) => {
      queueMicrotask(() => {
        readAgain = false;
        if (done) {
          reading = false;
          if (!canceled1) branch1._controller.close();
          if (!canceled2) branch2._controller.close();
          if (!canceled1 || !canceled2) resolveCancel(undefined);
          return;
        }
        if (!canceled1) branch1._controller.enqueue(value);
        if (!canceled2) branch2._controller.enqueue(value);
        reading = false;
        if (readAgain) pull();
      });
    }, noop);
    return resolved(undefined);
  };
  const cancelBoth = () => { resolveCancel(streamCancel(stream, [reason1, reason2])); };
  branch1 = new ReadableStream({ pull, cancel(reason) { canceled1 = true; reason1 = reason; if (canceled2) cancelBoth(); return cancelPromise; } });
  branch2 = new ReadableStream({ pull, cancel(reason) { canceled2 = true; reason2 = reason; if (canceled1) cancelBoth(); return cancelPromise; } });
  reader.closed.catch(e => {
    controllerError(branch1._controller, e);
    controllerError(branch2._controller, e);
    if (!canceled1 || !canceled2) resolveCancel(undefined);
  });
  return [branch1, branch2];
}
