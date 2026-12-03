const cases = { array: [1], string: "hi", set: new Set([1]), map: new Map([[1, 2]]), arrayKeys: [1].keys(), entries: Object.entries({ a: 1 }), setValues: new Set([1]).values(), mapEntries: new Map().entries(), generator: (function* () {})() };
for (const k of Object.keys(cases)) {
  const v = cases[k];
  const f = v[Symbol.iterator];
  let r = typeof f;
  if (r === "function") { try { const it = f.call(v); r += " next=" + typeof it.next; } catch (e) { r += " call threw " + e.message; } }
  console.log(k, r);
}
