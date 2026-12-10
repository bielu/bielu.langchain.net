async function ticks(fn) {
  let done = false;
  fn().then(() => { done = true; });
  let n = 0;
  while (!done && n < 50) { await null; n++; }
  return n;
}
async function leaf() { return 1; }
async function awaits() { await leaf(); }
async function awaits2() { await leaf(); await leaf(); }
async function retPromise() { return leaf(); }
async function retPromiseAwait() { return await leaf(); }
async function awaitThenable() { await { then(r) { r(1); } }; }
async function awaitNonPromise() { await 5; }
async function allOf() { await Promise.all([leaf(), leaf()]); }
async function allMap() { await Promise.all([1, 2].map(async (x) => { await leaf(); })); }
async function thenChain() { await Promise.resolve().then(() => 1).then(() => 2); }
async function tryAwait() { try { await leaf(); } finally { } }
async function newPromise() { await new Promise((res) => res(1)); }
async function newPromiseThenResolve() { await new Promise((res) => { leaf().then(res); }); }
async function* gen() { yield 1; yield 2; }
async function forAwait() { for await (const x of gen()) { } }
async function run() {
  const cases = { leaf, awaits, awaits2, retPromise, retPromiseAwait, awaitThenable, awaitNonPromise, allOf, allMap, thenChain, tryAwait, newPromise, newPromiseThenResolve, forAwait };
  const out = [];
  for (const [k, f] of Object.entries(cases)) out.push(k + "=" + (await ticks(f)));
  console.log(out.join(" "));
}
run();
