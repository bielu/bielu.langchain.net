class T { constructor(v) { this.v = v; } then(res, rej) { return Promise.resolve(this.v).then(res, rej); } }
class U { constructor(v) { this.v = v; } then(res) { res(this.v); } }
const plain = { then(res) { res("plain"); } };
async function main() {
  console.log("class-then", await new T("a"));
  console.log("class-then-sync", await new U("b"));
  console.log("plain", await plain);
  console.log("resolve", await Promise.resolve(new T("c")));
  console.log("all", JSON.stringify(await Promise.all([new T("d"), new U("e")])));
  const r = await new Promise((res) => res(new U("f"))); console.log("inRes", r);
}
main().then(() => console.log("done"), (e) => console.log("ERR", e.message));
