class E1 extends Error { name = "E1"; }
class E5 extends Error { readonly_ = 1; constructor(m) { super(m); } }
class Base extends Error {}
class E6 extends Base { name = "E6"; constructor(m) { super(m); this.q = 2; } }
function t(n, f) { try { console.log(n, f()); } catch (e) { console.log(n, "ERR", e.message); } }
function run() {
  t("field", () => { const e = new E1("x"); return [e.name, e.message]; });
  t("fieldMid", () => { const e = new E6("x"); return [e.name, e.message, e.q]; });
  t("protoSet", () => { function F() {} F.prototype = Object.create(Error.prototype); F.prototype.name = "F"; return new F().name; });
  t("errProtoDesc", () => { const d = Object.getOwnPropertyDescriptor(Error.prototype, "name"); return [d && d.writable, d && d.value]; });
  t("toString", () => String(new Error("m")) + "|" + new E1("x").toString());
}
run();
