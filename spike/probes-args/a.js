function t(label, f) { try { console.log(label, f()); } catch (e) { console.log(label, "FAIL", e.message); } }
function target(a, b) { return String(a) + "," + String(b); }
t("a arguments direct", function () { function f() { return arguments.length + ":" + arguments[0]; } return f("x"); });
t("b apply array", function () { return target.apply(null, [1, 2]); });
t("c apply arguments", function () { function f() { return target.apply(this, arguments); } return f(1, 2); });
t("d apply arguments, declared param", function () { function f(_x) { return target.apply(this, arguments); } return f(1, 2); });
t("e arguments saved and captured", function () { function f() { var e = arguments; return (function () { return target.apply(null, e); })(); } return f(1, 2); });
t("f returned wrapper", function () { function wrap(n) { return function () { var t = this, e = arguments; return n.apply(t, e); }; } return wrap(target)(1, 2); });
function outer(_x) { return inner.apply(this, arguments); }
function inner() { inner = function (a, b) { return target(a, b); }; return inner.apply(this, arguments); }
t("g self-reassigning function", function () { return outer(1, 2); });
t("h second call", function () { return outer(3, 4); });
