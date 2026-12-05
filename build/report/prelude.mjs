// Runs before every other module of the linked SDK. The runtime's own streams are
// stubs, so the standard ones come from a JavaScript implementation, compiled like
// the rest. It must come first: `class X extends ReadableStream` binds its parent
// when the module is initialised.
import {
  ByteLengthQueuingStrategy, CountQueuingStrategy, ReadableStream, TransformStream, WritableStream,
} from "web-streams-polyfill";

Object.assign(globalThis, {
  ByteLengthQueuingStrategy, CountQueuingStrategy, ReadableStream, TransformStream, WritableStream,
});
