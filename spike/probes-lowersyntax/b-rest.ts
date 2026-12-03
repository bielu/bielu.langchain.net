async function main() {
  const { a, ...r } = await Promise.resolve({ a: 1, b: 2, c: 3 });
  console.log(a, Object.keys(r).join(), r.c);
  const [h, ...t] = await Promise.resolve([1, 2, 3]);
  console.log(h, t.join());
  const merged = { ...r, d: await Promise.resolve(4) };
  console.log(JSON.stringify(merged));
}
main();
