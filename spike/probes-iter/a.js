function make(label) {
  var i = 0, it = {
    next: function () { return { value: ++i, done: i > 3 }; },
    return: function () { console.log(label, "return called"); return { done: true }; }
  };
  var o = {}; o[Symbol.iterator] = function () { return it; };
  return o;
}
for (var a of make("a break")) { break; }
(function () { for (var b of make("b return")) { return b; } })();
try { for (var c of make("c throw")) { throw new Error("x"); } } catch (e) { console.log("c caught"); }
outer: for (var k = 0; k < 1; k++) { for (var d of make("d outer continue")) { continue outer; } }
for (var f of make("e normal")) { }
var [x] = make("f destructure"); console.log("f", x);
console.log("end");
