function run() {
  const none = undefined;
  const some = { b: { c: { d: 4 }, f(x) { return { g: x + 1 }; }, arr: [1, 2] } };
  const calls = [];
  const spy = { get b() { calls.push("b"); return { c: 1 }; } };
  const out = [];
  const t = (f) => { try { out.push(String(f())); } catch (e) { out.push("throws"); } };
  t(() => none?.b.c.d); t(() => some?.b.c.d); t(() => none?.["b"].c); t(() => some?.["b"].c.d);
  t(() => none?.b.f(1)); t(() => some?.b.f(1).g); t(() => none?.b.f(1).g); t(() => none?.b.f?.(1).g);
  t(() => some?.b.nope?.(1)); t(() => none?.b.arr[0]); t(() => some?.b.arr[1]); t(() => (none?.b).c);
  t(() => none?.b.c ?? "dflt"); t(() => spy?.b.c); t(() => none?.b?.c.d); t(() => some.b?.c.d); t(() => some.x?.c.d);
  out.push(calls.join(","));
  console.log(out.join("|"));
}
run();
