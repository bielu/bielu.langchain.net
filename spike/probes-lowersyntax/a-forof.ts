async function main() {
  const out: string[] = [];
  for (const x of [1, 2]) { await null; out.push("a" + x); }
  for (const c of "hi") { await null; out.push(c); }
  for (const [k, v] of new Map([["m", 1]])) { await null; out.push(k + v); }
  for (const x of new Set([7])) { await null; out.push("s" + x); }
  for (const [k, v] of Object.entries({ e: 2 })) { await null; out.push(k + v); }
  function* g() { try { yield 1; yield 2; } finally { out.push("closed"); } }
  for (const x of g()) { await null; out.push("g" + x); break; }
  console.log(out.join(","));
}
main();
