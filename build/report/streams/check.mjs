// node build/report/streams/check.mjs: runs the same stream scenarios on Node's ReadableStream and on ours, and fails when what
// they print differs. Needs web-streams-polyfill where Node finds it (npm install in build/report).
import { behave } from "./behaviour.mjs";
import { ReadableStream } from "./readable-stream.mjs";

const node = await behave(globalThis.ReadableStream, WritableStream, TransformStream);
const ours = await behave(ReadableStream, WritableStream, TransformStream);
if (node === ours) {
  console.log(`same as Node: ${node.split("\n").length} lines`);
} else {
  const a = node.split("\n"), b = ours.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) console.log(`line ${i + 1}\n  node: ${a[i]}\n  ours: ${b[i]}`);
  process.exitCode = 1;
}
