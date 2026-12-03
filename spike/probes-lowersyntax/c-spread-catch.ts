const sum = (...n: number[]) => n.reduce((x, y) => x + y, 0);
class P { v: number; constructor(a: number, b: number) { this.v = a + b; } }
async function main() {
  const xs = [1, 2];
  console.log(sum(...xs, await Promise.resolve(3)));
  console.log([0, ...xs, ...new Set([5])].join(), Math.max(...xs), new P(...(xs as [number, number])).v);
  try { await Promise.reject(new Error("x")); } catch { console.log("caught"); }
}
main();
