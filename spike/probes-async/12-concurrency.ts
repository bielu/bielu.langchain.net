async function* g(i: number) { await new Promise<void>(r => setTimeout(r, 50)); yield i; }
async function one(i: number) { let s = 0; for await (const v of g(i)) s += v; return s; }
async function main() { const t = Date.now(); const r = await Promise.all(Array.from({ length: 500 }, (_, i) => one(i))); console.log(r.reduce((a, b) => a + b, 0), Date.now() - t < 5000); }
main();
