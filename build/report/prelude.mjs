// Runs before every other module of the linked SDK. The runtime's own streams are
// stubs, so the standard ones come from JavaScript implementations, compiled like
// the rest. It must come first: `class X extends ReadableStream` binds its parent
// when the module is initialised. ReadableStream is ours (streams/readable-stream.mjs),
// which costs a fraction of the polyfill's; the others are the polyfill's.
import {
  ByteLengthQueuingStrategy, CountQueuingStrategy, TransformStream, WritableStream,
} from "web-streams-polyfill";
import { ReadableStream } from "./readable-stream.mjs";

// The polyfill has no text streams
class TextStream {
  #transform;
  constructor(transformer) { this.#transform = new TransformStream(transformer); }
  get readable() { return this.#transform.readable; }
  get writable() { return this.#transform.writable; }
}

class TextEncoderStream extends TextStream {
  constructor() {
    const encoder = new TextEncoder();
    // The first half of a surrogate pair waits for the second, which may be in the next chunk
    let half = "";
    super({
      transform(chunk, controller) {
        let text = half + String(chunk);
        const last = text.charCodeAt(text.length - 1);
        half = last >= 0xd800 && last <= 0xdbff ? text.slice(-1) : "";
        if (half) text = text.slice(0, -1);
        if (text) controller.enqueue(encoder.encode(text));
      },
      flush(controller) { if (half) controller.enqueue(encoder.encode("\ufffd")); },
    });
  }
  get encoding() { return "utf-8"; }
}

class TextDecoderStream extends TextStream {
  #decoder;
  constructor(label = "utf-8", options = {}) {
    const decoder = new TextDecoder(label, options);
    super({
      transform(chunk, controller) {
        const text = decoder.decode(chunk, { stream: true });
        if (text) controller.enqueue(text);
      },
      flush(controller) {
        const text = decoder.decode();
        if (text) controller.enqueue(text);
      },
    });
    this.#decoder = decoder;
  }
  get encoding() { return this.#decoder.encoding; }
  get fatal() { return this.#decoder.fatal; }
  get ignoreBOM() { return this.#decoder.ignoreBOM; }
}

Object.assign(globalThis, {
  ByteLengthQueuingStrategy, CountQueuingStrategy, ReadableStream, TransformStream, WritableStream,
  TextEncoderStream, TextDecoderStream,
});
