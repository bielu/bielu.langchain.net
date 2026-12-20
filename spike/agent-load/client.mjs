// node client.mjs <url> <question> <concurrency,...> <seconds>: time to the first token and to the end, and answers per second
const [url, question, levels, seconds] = process.argv.slice(2);
const body = JSON.stringify({ messages: [{ role: "user", content: question }] });
async function ask() {
  const start = performance.now();
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  let first, text = "";
  const decoder = new TextDecoder();
  for await (const part of response.body) {
    text += decoder.decode(part, { stream: true });
    // the first message of the model with text, after the tool where there is one
    if (first === undefined && /"type":"ai","content":"[^"]/.test(text)) first = performance.now() - start;
  }
  const messages = JSON.parse(text);
  if (first === undefined) throw new Error("no answer: " + text.slice(0, 300));
  return { first, total: performance.now() - start, messages: messages.length, tool: messages.some((m) => m.type === "tool") };
}
const at = (values, share) => values.sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))].toFixed(0).padStart(6);
for (const level of levels.split(",").map(Number)) {
  const results = [], errors = new Map();
  const start = performance.now(), end = start + seconds * 1000;
  await Promise.all(Array.from({ length: level }, async () => {
    do {
      try { results.push(await ask()); } catch (error) { const text = String(error.cause ?? error); errors.set(text, (errors.get(text) ?? 0) + 1); }
    } while (performance.now() < end);
  }));
  const elapsed = (performance.now() - start) / 1000;
  if (results.length) console.log(`${String(level).padStart(4)} at once: ${(results.length / elapsed).toFixed(1).padStart(7)} answers/s | first token ms p50 ${at(results.map((r) => r.first), 0.5)} p95 ${at(results.map((r) => r.first), 0.95)} | whole ms p50 ${at(results.map((r) => r.total), 0.5)} p95 ${at(results.map((r) => r.total), 0.95)} | ${results.length} answers, with tool ${results.filter((r) => r.tool).length}`);
  for (const [text, count] of errors) console.log(`     ${count} x ${text.slice(0, 200)}`);
}
