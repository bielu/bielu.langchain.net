// The facade of src/Bielu.LangChain/typescript on Node, with the model and the tools that Program.cs has.
// node node.mjs <folder of the facade> ; run it where the packages of the SDK are installed
// With DIRECT=1 the host gives the messages to the caller itself, as C# does; otherwise all of them pass through the facade.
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
const direct = process.env.DIRECT === "1";
// As MessageText.Read in C#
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
const host = (give, payload, onChunk, done) => {
  const messages = read(payload);
  if (direct) {
    const asks = messages.at(-1).role !== "tool";
    let whole = "";
    for (let i = 0; i < (asks ? 0 : 30); i++) {
      whole += "word ";
      give({ type: "ai", content: "word " });
    }
    if (asks) {
      soon(() => onChunk('{"toolCalls":[{"id":"call_1","name":"add","args":{"a":17,"b":25}}],"text":""}', false));
      give({ type: "ai", content: "", toolCalls: [{ id: "call_1", name: "add", args: { a: 17, b: 25 } }] });
    }
    soon(() => done(whole));
    return;
  }

  if (messages.at(-1).role !== "tool") soon(() => onChunk('{"toolCalls":[{"id":"call_1","name":"add","args":{"a":17,"b":25}}],"text":""}', false));
  else for (let i = 0; i < 30; i++) soon(() => onChunk("word ", true));
  soon(done);
};
const add = (give, json, resolve, _, id) => {
  const { a, b } = JSON.parse(json);
  if (direct) give({ type: "tool", content: String(a + b), toolCallId: id });
  soon(() => resolve(String(a + b), direct));
};
const time = (_, resolve) => soon(() => resolve(new Date().toISOString()));
const spec = JSON.stringify({ kind: "agent", model: 0, tools: [{ name: "add", description: "Adds two numbers a and b and returns the sum.", host: 2 }, { name: "get_current_time", description: "Gets the current date and time.", host: 3 }] });
// As MessageText.Input in C#
const message = (type, content) => `${type} ${content.length} -1 0\n${content}`;
const input = "#" + message("system", "You are a helpful assistant.") + message("human", "add 17 and 25");
async function load(seconds) {
  const until = performance.now() + seconds * 1000;
  let answers = 0;
  await Promise.all(Array.from({ length: +(process.env.USERS ?? 10) }, async () => {
    while (performance.now() < until) {
      let messages = 0;
      const give = () => messages++;
      const result = JSON.parse(await stream(spec, input, give, () => { throw new Error("not streamed"); }, host.bind(null, give), add.bind(null, give), time));
      if (!result.ok || messages !== 32) throw new Error(messages + " messages: " + JSON.stringify(result));
      answers++;
    }
  }));
  return answers;
}
if (process.env.CURVE) {
  const each = Array(+process.env.CURVE + 1).fill(0);
  await Promise.all(Array.from({ length: +(process.env.USERS ?? 10) }, async () => {
    for (let age = 0; age < each.length - 1;) {
      await stream(spec, input, () => {}, () => {}, host.bind(null, () => {}), add.bind(null, () => {}), time);
      age = Math.min(Math.floor(performance.now() / 1000), each.length - 1);
      each[age]++;
    }
  }));
  console.log("answers in each second: " + each.slice(0, -1).join(" "));
  process.exit(0);
}
await load(+(process.env.WARM ?? 25));
const run = +(process.env.RUN ?? 10);
const count = await load(run);
console.log(`Node${direct ? ", messages handed over by the host" : ""}: ${(run * 1000 / count).toFixed(2)} ms per answer, ${(count / run).toFixed(0)} answers/s`);
process.exit(0);
