function a() { var t; function read() { return t; } function mid() { (function () { t = "set"; })(); } mid(); return read(); }
console.log("a two levels, declarations", a());
function b() { var t; function read() { return t; } this.go = function () { (function () { t = "set"; })(); return read(); }; }
console.log("b method then nested", new b().go());
function c() { var t, n; function read() { return t; } function w(x) { t = n = x; } w("set"); return read(); }
console.log("c chained assign", c());
function d() { var t; function read() { return typeof t; } function w() { t = "set"; } w(); return read(); }
console.log("d one level", d());
function e() { var t, n; function read() { return t; } this.go = function () { return new Promise(function (res) { n ? n = n.next = 1 : (t = n = "set", res()); }); }; this.read = read; }
var x = new e(); x.go().then(function () { console.log("e after promise", x.read()); });
function f() { var t; function read() { return t; } var w = function () { return function () { t = "set"; }; }; w()(); return read(); }
console.log("f returned closure", f());
function g() { var t; function resume() { settle(); } function settle() { console.log("g settle sees", t); } this.go = function () { (function () { t = "set"; resume(); })(); }; }
new g().go();
