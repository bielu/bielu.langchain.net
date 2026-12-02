function t(label, f) { try { console.log(label, f()); } catch (e) { console.log(label, "FAIL", e.message); } }
function id(x) { return x; }
t("a self recursion", function () { var f = function fact(n) { return n < 2 ? 1 : n * fact(n - 1); }; return f(4); });
t("b passed as arg, self ref", function () { return id(function me() { return typeof me; })(); });
t("c name used by enclosing call arg", function () { return id(function outer() { return id(function () { return typeof outer; })(); })(); });
t("d second argument refers to name", function () { function w(fn, mark) { return typeof mark; } return w(function _c() {}, typeof _c); });
t("e babel shape", function () { function wrap(a) { return a; } function run(g, mark) { return typeof mark; } return wrap(function _callee() { return run(function (c) { return c; }, _callee); })(); });
var top = id(function topName() { return typeof topName; });
t("f module level", top);
function decl() { return wrapIt(function _callee2() { return typeof _callee2; }); }
function wrapIt(a) { return a(); }
t("g inside declaration", decl);
