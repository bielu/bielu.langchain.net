// The facade of src/Bielu.LangChain/typescript on Node, with the model and the tools that Program.cs has.
// node node.mjs <folder of the facade> ; run it where the packages of the SDK are installed
import fs from "node:fs";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL } from "node:url";
const out = path.resolve("facade");
fs.mkdirSync(out, { recursive: true });
for (const file of fs.readdirSync(process.argv[2])) fs.writeFileSync(path.join(out, file.replace(/\.ts$/, ".js")), stripTypeScriptTypes(fs.readFileSync(path.join(process.argv[2], file), "utf8")));
fs.writeFileSync(path.join(out, "package.json"), '{"type":"module"}');
const { stream } = await import(pathToFileURL(path.join(out, "dotnet_exports.js")));
const soon = action => setImmediate(action); // C# hands each piece over as one item of work
// As ModelHost.ReadMessages in C#
const read = payload => {
  const messages = [];
  for (let at = 0; at < payload.length;) {
    const end = payload.indexOf("\n", at);
    const [role, text, id, calls] = payload.slice(at, end).split(" ");
    at = end + 1;
    const next = length => length < 0 ? undefined : payload.slice(at, at += length);
    const message = { role, content: next(+text), toolCallId: next(+id) };
    if (+calls > 0) message.toolCalls = JSON.parse(next(+calls));
    messages.push(message);
  }
  return messages;
};
const host = (payload, onChunk, done) => {
  const messages = read(payload);
  if (messages.at(-1).role !== "tool") soon(() => onChunk('{"toolCalls":[{"id":"call_1","name":"add","args":{"a":17,"b":25}}],"text":""}', false));
  else for (let i = 0; i < 30; i++) soon(() => onChunk("word ", true));
  soon(done);
};
const add = (json, resolve) => { const { a, b } = JSON.parse(json); soon(() => resolve(String(a + b))); };
const time = (_, resolve) => soon(() => resolve(new Date().toISOString()));
const spec = JSON.stringify({ kind: "agent", model: 0, tools: [{ name: "add", description: "Adds two numbers a and b and returns the sum.", host: 2 }, { name: "get_current_time", description: "Gets the current date and time.", host: 3 }] });
const message = (type, content) => ({ type, content, text: content });
const input = JSON.stringify({ text: "add 17 and 25", messages: [message("system", "You are a helpful assistant."), message("human", "add 17 and 25")] });
async function load(seconds) {
  const until = performance.now() + seconds * 1000;
  let answers = 0;
  await Promise.all(Array.from({ length: +(process.env.USERS ?? 10) }, async () => {
    while (performance.now() < until) {
      let messages = 0;
      const result = JSON.parse(await stream(spec, input, () => messages++, () => { throw new Error("not streamed"); }, host, add, time));
      if (!result.ok || messages !== 32) throw new Error(messages + " messages: " + JSON.stringify(result));
      answers++;
    }
  }));
  return answers;
}
await load(+(process.env.WARM ?? 25));
const run = +(process.env.RUN ?? 10);
const count = await load(run);
console.log(`Node: ${(run * 1000 / count).toFixed(2)} ms per answer, ${(count / run).toFixed(0)} answers/s`);
process.exit(0);
