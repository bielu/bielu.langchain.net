var n = Symbol.iterator;
var gp = Object.getPrototypeOf;
function t(label, f) { try { console.log(label, f()); } catch (e) { console.log(label, "FAIL", e.message); } }
t("a [][n]()", function () { return typeof [][n](); });
t("b nested arg", function () { return typeof gp(gp([][n]())); });
t("c ternary", function () { var x = [][n] ? gp(gp([][n]())) : 1; return typeof x; });
t("d o[k]() this", function () { var o = { v: 1, m: function () { return this.v; } }, k = "m"; return o[k](); });
t("e comma/closure", function () { var r; return (function () { var k = n; return typeof [][k](); })(); });
