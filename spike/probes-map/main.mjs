function esc(value, pathSet = new WeakSet(), depth = 0) {
  if (depth > 5) return "TOO DEEP";
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    if (pathSet.has(value)) return "CYCLE";
    pathSet.add(value);
    const result = {};
    for (const [key, val] of Object.entries(value)) result[key] = esc(val, pathSet, depth + 1);
    pathSet.delete(value);
    return result;
  }
  return value;
}
function run() {
  const ws = new WeakSet(); const o = {}; ws.add(o);
  console.log("ws", ws.has(o), ws.has({}));
  const obj = { name: "test" }; obj.self = obj;
  console.log("esc", JSON.stringify(esc(obj)));
  const [[k, v]] = Object.entries({ a: obj });
  console.log("entries same", v === obj);
  const e2 = Object.entries(obj); console.log("self same", e2[1][1] === obj);
  const nested = { n: 1, child: obj };
  const w2 = new WeakSet(); w2.add(obj); console.log("w2", w2.has(Object.entries(nested)[1][1]));
}
run();
