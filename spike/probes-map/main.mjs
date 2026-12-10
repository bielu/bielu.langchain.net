function t(n, f) { try { console.log(n, f()); } catch (e) { console.log(n, "ERR", e.message); } }
function Fn() { return new.target === undefined ? "called" : "constructed"; }
class K { constructor() { this.nt = new.target === K; } }
class Sub extends K { }
const arrowHolder = function () { const f = () => new.target; return f() === undefined ? "arrow-undef" : "arrow-set"; };
class M { constructor() { const f = () => new.target; this.ok = f() === M; } }
const o = { m() { return typeof new.target; } };
function run() {
  t("fn-call", () => Fn());
  t("fn-new", () => new Fn() instanceof Fn);
  t("class", () => new K().nt);
  t("sub", () => new Sub().nt);
  t("arrow", () => new arrowHolder() && arrowHolder());
  t("ctor-arrow", () => new M().ok);
  t("method", () => o.m());
  t("iife", () => (function () { return typeof new.target; })());
  t("proto-trick", () => { function A() { if (!new.target) return new A(); this.x = 1; } return A().x; });
}
run();
