class A { constructor() { this.content = [1, 2]; } get cb() { return this.content.length; } m() { return this.content.length; } }
class B extends A { get cb() { return super.cb + 100; } m() { return super.m() + 100; } }
function run() {
  const b = new B();
  console.log("method", b.m());
  try { console.log("getter", b.cb); } catch (e) { console.log("getter ERR", e.message); }
}
run();
