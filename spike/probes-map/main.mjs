function run() {
  const breaker = { configurable: true, get() { return undefined; } };
  const proto = {};
  Object.defineProperty(proto, "k", { configurable: true, get() {
    Object.defineProperty(this, "k", breaker);
    const value = "computed";
    Object.defineProperty(this, "k", { configurable: true, writable: true, value });
    return value;
  } });
  const o = Object.create(proto);
  console.log(o.k, o.k, typeof o.k);
  const p = {};
  Object.defineProperty(p, "x", { configurable: true, get() { return 1; } });
  Object.defineProperty(p, "x", { configurable: true, writable: true, value: 2 });
  console.log(p.x, JSON.stringify(Object.getOwnPropertyDescriptor(p, "x")));
}
run();
