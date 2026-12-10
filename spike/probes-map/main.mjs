
function t(f) { try { return String(f()); } catch (e) { return e.name + ":" + e.message.split("
")[0]; } }
function run() {
  const out: string[] = [];
  out.push(t(() => JSON.stringify({ toJSON() { return { a: 1 }; } })));
  out.push(t(() => JSON.stringify({ x: { toJSON(k) { return "k=" + k; } } })));
  out.push(t(() => JSON.stringify({ a: 1, b: 2 }, (k, v) => (k === "a" ? undefined : v))));
  out.push(t(() => JSON.stringify({ a: 1, b: 2, c: 3 }, ["c", "a"])));
  out.push(t(() => JSON.stringify({ a: [1, 2], b: {} , c: []}, null, 2)));
  out.push(t(() => JSON.stringify({ a: 1 }, null, "--")));
  out.push(t(() => JSON.stringify({ d: new Date(0) })));
  out.push(t(() => JSON.stringify(new String("x"))));
  out.push(t(() => JSON.stringify([new Number(3), new Boolean(false)])));
  out.push(t(() => JSON.stringify([undefined, () => 1, Symbol("s")])));
  out.push(t(() => JSON.stringify({ [Symbol("s")]: 1, a: 1 })));
  out.push(t(() => { const o = {}; o.o = o; return JSON.stringify(o); }));
  out.push(t(() => { const a = { name: "a" }; return JSON.stringify({ x: a, y: a }); }));
  out.push(t(() => JSON.stringify([1e21, 1e-7, -0, 0.1, NaN])));
  out.push(t(() => JSON.stringify(JSON.parse('{"a":1,"b":[2]}', (k, v) => (typeof v === "number" ? v + 1 : v)))));
  out.push(t(() => JSON.parse("{bad")).split(":")[0]);
  console.log(out.join("|"));
}
run();